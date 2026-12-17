import { randomUUID } from 'node:crypto';
import { detectCategory, extractRequestSemantics } from './products.mjs';
import { parseQuantity } from './units.mjs';
import { fromMicros } from './catalog.mjs';
import { optimizeBasket, quoteOne, recalculateQuantity } from './service.mjs';
import { conversationResolver } from './conversation-cache.mjs';

export function positionWord(count) {
  const n = Math.abs(Math.trunc(count));
  if (n % 100 >= 11 && n % 100 <= 14) return 'позиций';
  return n % 10 === 1 ? 'позиция' : n % 10 >= 2 && n % 10 <= 4 ? 'позиции' : 'позиций';
}

const validItem = (item) => item && typeof item.request_id === 'string' && item.request_id.trim().length > 0 && item.request_id.length <= 128 && typeof item.text === 'string';
function isCompleteNeed(text) { return Boolean(parseQuantity(text) && extractRequestSemantics(text).category); }

function splitCompound(text) {
  const separators = [...text.matchAll(/\s+(?:и|а\s+также|плюс)\s+|[,;]\s+|\n+/giu)];
  for (const match of separators) {
    const left = text.slice(0, match.index).trim();
    const right = text.slice(match.index + match[0].length).trim();
    if (isCompleteNeed(left) && isCompleteNeed(right)) return [...splitCompound(left), ...splitCompound(right)];
  }
  return [text.trim()];
}

export function splitNaturalLanguageNeeds(message) {
  if (typeof message !== 'string' || !message.trim()) throw new Error('message must be a non-empty string');
  if (message.length > 2000) throw new Error('message exceeds 2000 characters');
  const normalizedMessage = message.replace(/(?<![\p{L}\p{N}.,])(\d+(?:[.,]\d+)?)\s+(?=(?:курин(?:ое|ые|ых)?\s+)?яиц)/giu, '$1 шт ');
  return splitCompound(normalizedMessage.replace(/(^|\n)[ \t]*(?:[-*•]|\d+[.)])[ \t]*/gu,'$1').trim()).filter(Boolean);
}

function validateContext(context) {
  if (context === undefined || context === null) return { items: [], pending_text: '', history: [], undo_stack: [] };
  if (typeof context !== 'object' || Array.isArray(context) || !Array.isArray(context.items) || context.items.length > 24) throw new Error('context must contain at most 24 items');
  if (context.items.some((item) => !validItem(item) || item.text.length > 2000)) throw new Error('context contains an invalid item');
  if (new Set(context.items.map((item) => item.request_id)).size !== context.items.length) throw new Error('context contains duplicate item IDs');
  if (context.items.some((item) => Object.keys(item).some((key) => !['request_id','text','quantity','unit'].includes(key)))) throw new Error('context item has an unsupported field');
  if (context.pending_text !== undefined && (typeof context.pending_text !== 'string' || context.pending_text.length > 2000)) throw new Error('context pending_text is invalid');
  const history = Array.isArray(context.history) ? context.history.slice(-12) : [];
  if (history.some((turn) => !turn || !['user','assistant'].includes(turn.role) || typeof turn.content !== 'string' || turn.content.length > 2000)) throw new Error('context history is invalid');
  const undoStack = context.undo_stack ?? [];
  if (!Array.isArray(undoStack) || undoStack.length > 10) throw new Error('context undo_stack is invalid');
  const snapshots = undoStack.map((snapshot) => {
    if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot) || !Array.isArray(snapshot.items) || snapshot.items.length > 24
      || typeof snapshot.pending_text !== 'string' || snapshot.pending_text.length > 2000) throw new Error('context undo_stack contains an invalid snapshot');
    if (snapshot.items.some((item) => !validItem(item) || item.text.length > 2000
      || Object.keys(item).some((key) => !['request_id','text','quantity','unit'].includes(key)))) throw new Error('context undo_stack contains an invalid item');
    if (new Set(snapshot.items.map((item) => item.request_id)).size !== snapshot.items.length) throw new Error('context undo_stack contains duplicate item IDs');
    return { items: snapshot.items.map((item) => ({ ...item })), pending_text: snapshot.pending_text };
  });
  return { items: context.items.map((item) => ({ ...item })), pending_text: context.pending_text ?? '', history, undo_stack: snapshots,
    resolved_specs: Array.isArray(context.resolved_specs) ? context.resolved_specs.slice(-48) : [] };
}

function appendHistory(context, message, assistant) {
  context.history = [...context.history, { role: 'user', content: message.slice(0, 2000) }, { role: 'assistant', content: assistant.slice(0, 2000) }].slice(-12);
}

function matchingContextItem(items, text) {
  const category = detectCategory(text);
  const matching = category ? items.filter((item) => detectCategory(item.text) === category) : [];
  if (matching.length === 1) return matching[0];
  if (!category && items.length === 1) return items[0];
  return null;
}

function clarificationResponse(context, message, question) {
  appendHistory(context, message, question);
  return { status: 'clarification_required', assistant_message: question, context, basket: null };
}

function isUndoCommand(message) {
  return /^(?:отмени(?:ть)?|отмена|отмени(?:\s+(?:последнее\s+действие|последнее\s+изменение|последнее\s+добавление|последнее\s+удаление|последнюю\s+операцию|последнее|последний|последнюю|действие|изменение|добавление|удаление))?|откат(?:и|ить)?(?:\s+(?:последнее\s+действие|последнее|действие))?|верни(?:\s+(?:как было|назад|предыдущее состояние))?|undo)$/iu.test(message.trim());
}
function isDeleteCommand(message) {
  return /^(?:пожалуйста[, ]*)?(?:удали(?:ть)?|убери|убрать|исключи|исключить|вычеркни|вычеркнуть)(?=\s|$)/iu.test(message.trim());
}
function deleteTargetText(message) {
  return message.trim()
    .replace(/^(?:пожалуйста[, ]*)?(?:удали(?:ть)?|убери|убрать|исключи|исключить|вычеркни|вычеркнуть)\s*/iu, '')
    .replace(/^(?:из|с)\s+(?:корзины|заказа|списка)\s*/iu, '')
    .replace(/^(?:позицию|товар|ингредиент)\s*/iu, '')
    .replace(/\s+(?:из|с)\s+(?:корзины|заказа|списка)$/iu, '')
    .trim();
}
function pushUndo(context) {
  const snapshot = { items: context.items.map((item) => ({ ...item })), pending_text: context.pending_text };
  context.undo_stack = [...(context.undo_stack ?? []), snapshot].slice(-10);
}
async function calculateCurrentContext(context, message, catalog, provider, mode, note = '') {
  const finish = () => {
    context.resolved_specs = provider.exportTokens();
    return provider.usedRules ? [note, 'Для восстановления использован резервный разбор требований.'].filter(Boolean).join(' ') : note;
  };
  if (!context.items.length) {
    const assistantMessage = [finish(), context.pending_text ? 'Уточнение ожидает продолжения.' : 'Корзина пуста. Добавьте товар, чтобы продолжить.'].filter(Boolean).join(' ');
    appendHistory(context, message, assistantMessage);
    return { status: 'updated', calculation_mode: 'empty', assistant_message: assistantMessage, context, basket: null };
  }
  if (context.items.length === 1 && mode !== 'basket') {
    const item = context.items[0];
    const quote = item.quantity !== undefined ? await recalculateQuantity(item, catalog, provider) : await quoteOne(item, catalog, provider);
    const success = quote.status !== 'no_match';
    const offer = success ? catalog.find(o => o.offer_id === quote.offer_id) : null;
    const basket = success ? {
      status: 'optimal', lines: [{
        need_id: item.request_id, offer_id: quote.offer_id, supplier_id: offer.supplier_id,
        packs: quote.packs, quantity: quote.quantity, unit: quote.unit,
        requested_quantity: quote.requested_quantity, requested_unit: quote.requested_unit,
        fulfilled_quantity: quote.quantity, surplus: quote.surplus,
        merchandise_rub: quote.total_rub, status: quote.status, substitutions: [], explanation: quote.explanation,
      }], suppliers: [{ supplier_id: offer.supplier_id, merchandise_rub: quote.total_rub, delivery_rub: 0, total_rub: quote.total_rub }],
      merchandise_rub: quote.total_rub, delivery_rub: 0, total_rub: quote.total_rub, provider: quote.provider
    } : { status: 'no_feasible_basket', lines: [], suppliers: [], merchandise_rub: null, delivery_rub: null, total_rub: null, uncovered_need_ids: [item.request_id], reason: 'no_compatible_in_stock_offer', provider: quote.provider };
    const assistantMessage = [finish(), quote.explanation + (success ? ' Одна позиция: доставка и минимальная сумма заказа не учитываются.' : '')].filter(Boolean).join(' ');
    appendHistory(context, message, assistantMessage);
    return { status: success ? 'updated' : 'no_feasible_basket', calculation_mode: 'single', single_quote: quote, assistant_message: assistantMessage, context, basket, provider: quote.provider };
  }
  const basket = await optimizeBasket(context.items, catalog, provider);
  const calculationMessage = basket.status === 'optimal'
    ? 'Корзина пересчитана: ' + basket.lines.length + ' ' + positionWord(basket.lines.length) + ', итог ' + basket.total_rub + ' ₽.'
    : basket.constraint_explanation ?? 'Полную корзину по текущим ограничениям собрать не удалось. Уточните количество, характеристики или допустимую замену.';
  const assistantMessage = [finish(), calculationMessage].filter(Boolean).join(' ');
  appendHistory(context, message, assistantMessage);
  return { status: basket.status === 'optimal' ? 'updated' : 'no_feasible_basket', calculation_mode: 'basket', assistant_message: assistantMessage, context, basket };
}

export async function conversationTurn(input, catalog, upstream) {
  const message = typeof input?.message === 'string' ? input.message.trim() : '';
  const replay = isUndoCommand(message) || isDeleteCommand(message);
  const task = conversationTurnInternal(input, catalog, upstream, replay);
  if (!replay) return task;
  let timer;
  try {
    return await Promise.race([task, new Promise((_, reject) => {
      timer = setTimeout(() => reject(Object.assign(new Error('Не удалось вовремя восстановить расчёт. Повторите попытку.'), { status: 503, code: 'REPLAY_TIMEOUT' })), 3000);
      timer.unref?.();
    })]);
  } catch (error) {
    if (error?.code === 'REPLAY_TIMEOUT') throw error;
    throw Object.assign(new Error('Не удалось восстановить предыдущий расчёт. Повторите попытку.'), {
      status: 503, code: 'REPLAY_CALCULATION_FAILED',
    });
  } finally { clearTimeout(timer); }
}

async function conversationTurnInternal(input, catalog, upstream, replay) {
  if (!input || typeof input.message !== 'string') throw new Error('message is required');
  const message = input.message.trim();
  if (!message || message.length > 2000) throw new Error('message must contain 1–2000 characters');
  const mode = input.mode ?? 'auto';
  if (!['auto','single','basket'].includes(mode)) throw new Error('message calculation mode is unsupported');
  const context = validateContext(input.context);
  const provider = conversationResolver(upstream, context.resolved_specs, replay);
  const lower = message.toLocaleLowerCase('ru-RU');
  if (isUndoCommand(message)) {
    const previous = context.undo_stack.pop();
    if (previous) {
      context.items = previous.items.map((item) => ({ ...item }));
      context.pending_text = previous.pending_text;
      return calculateCurrentContext(context, message, catalog, provider, mode, 'Отменил последнее изменение.');
    }
    return calculateCurrentContext(context, message, catalog, provider, mode, 'Нечего отменять: предыдущих изменений нет.');
  }
  if (isDeleteCommand(message)) {
    const targetText = deleteTargetText(message);
    if (!context.items.length && context.pending_text) {
      pushUndo(context);
      context.pending_text = '';
      return calculateCurrentContext(context, message, catalog, provider, mode, 'Удалил незавершённый запрос.');
    }
    const category = detectCategory(targetText);
    const candidates = category ? context.items.filter((item) => detectCategory(item.text) === category) : [];
    const target = candidates.length === 1 ? candidates[0] : !category && !targetText && context.items.length === 1 ? context.items[0] : null;
    if (!target) {
      const question = !context.items.length ? 'В корзине пока нет позиций для удаления.'
        : category && candidates.length === 0 ? 'В текущей корзине нет позиции категории «' + category + '». Назовите товар из списка.'
        : 'Уточните, какую именно позицию удалить из корзины.';
      return clarificationResponse(context, message, question);
    }
    pushUndo(context);
    context.items = context.items.filter((item) => item.request_id !== target.request_id);
    return calculateCurrentContext(context, message, catalog, provider, mode, 'Удалил «' + target.text + '» из корзины.');
  }
  const changedQuantity = parseQuantity(message);
  const isQuantityEdit = changedQuantity && /колич|измен|замени|вместо|увелич|уменьш|сделай|поставь|давай\s+\d/u.test(lower);

  if (isQuantityEdit && context.items.length) {
    // In a multi-item edit, identify the item named before the edited quantity
    // (e.g. "измени количество яиц до 90 штук, молоко оставь как было").
    const quantityPosition = lower.indexOf(String(changedQuantity.rawAmount).replaceAll(',', '.'));
    const targetHint = quantityPosition >= 0 ? message.slice(0, quantityPosition) : message;
    const target = matchingContextItem(context.items, targetHint) ?? matchingContextItem(context.items, message);
    if (!target) return clarificationResponse(context, message, 'Какую позицию изменить? Уточните товар из текущей корзины.');
    pushUndo(context);
    target.quantity = fromMicros(changedQuantity.quantityMicros);
    target.unit = changedQuantity.unit;
  } else {
    const parts = splitNaturalLanguageNeeds(message);
    const needs = parts.filter(isCompleteNeed);
    // Full semantic provider must see a single natural-language request even
    // when the local number parser cannot resolve its quantity.
    if (!needs.length && parts.length===1 && !context.pending_text && !context.items.length && typeof provider.extractMany==='function' && detectCategory(message)) {
      const spec=await provider.extract({text:message});
      if(spec.category && !spec.invalidQuantity && spec.quantityMicros>0n){
        pushUndo(context);
        context.items.push({request_id:randomUUID(),text:message});
        context.pending_text='';
      }else{
        context.pending_text=message;
        return {...clarificationResponse(context,message,'Уточните количество и обязательные характеристики товара.'),provider:spec.source};
      }
    }
    if(context.items.length && !needs.length && parts.length===1 && context.items.at(-1)?.text===message && !context.pending_text) { /* already extracted */ }
    else
    if (needs.length === parts.length && needs.length > 0) {
      if (context.items.length + needs.length > 24) throw new Error('Conversation basket supports at most 24 items');
      pushUndo(context);
      context.items.push(...needs.map((text) => ({ request_id: randomUUID(), text })));
      context.pending_text = '';
    } else if (context.pending_text) {
      const combined = `${context.pending_text} ${message}`.trim();
      if (isCompleteNeed(combined)) {
        pushUndo(context);
        context.items.push({ request_id: randomUUID(), text: combined });
        context.pending_text = '';
      } else {
        pushUndo(context);
        context.pending_text = combined.slice(0, 2000);
        return clarificationResponse(context, message, 'Уточните одновременно товар и количество, например: «молоко пастеризованное 3,2%, 5 л».');
      }
    } else if (context.items.length && !changedQuantity) {
      const target = matchingContextItem(context.items, message);
      if (!target) return clarificationResponse(context, message, 'К какой позиции относится уточнение? Назовите товар из текущей корзины.');
      pushUndo(context);
      target.text = `${target.text}; ${message}`.slice(0, 2000);
    } else {
      pushUndo(context);
      context.pending_text = message;
      if (changedQuantity && parts.length === 1 && !detectCategory(message) && typeof provider.suggestCategory === 'function') {
        const suggestion = await provider.suggestCategory({ text: message });
        if (suggestion) return { ...clarificationResponse(context, message, 'Уточните категорию товара. Вы имеете в виду «' + suggestion.category + '»? Напишите название категории для подтверждения.'), provider: suggestion.source };
      }
      return clarificationResponse(context, message, 'Уточните товар и количество для закупки, например: «Яйцо куриное С1, 45 штук».');
    }
  }

  return calculateCurrentContext(context, message, catalog, provider, mode);
}

