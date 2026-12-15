import { randomUUID } from 'node:crypto';
import { detectCategory, extractRequestSemantics } from './products.mjs';
import { parseQuantity } from './units.mjs';
import { fromMicros } from './catalog.mjs';
import { optimizeBasket, quoteOne, recalculateQuantity } from './service.mjs';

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
  if (context === undefined || context === null) return { items: [], pending_text: '', history: [] };
  if (typeof context !== 'object' || Array.isArray(context) || !Array.isArray(context.items) || context.items.length > 24) throw new Error('context must contain at most 24 items');
  if (context.items.some((item) => !validItem(item) || item.text.length > 2000)) throw new Error('context contains an invalid item');
  if (new Set(context.items.map((item) => item.request_id)).size !== context.items.length) throw new Error('context contains duplicate item IDs');
  if (context.items.some((item) => Object.keys(item).some((key) => !['request_id','text','quantity','unit'].includes(key)))) throw new Error('context item has an unsupported field');
  if (context.pending_text !== undefined && (typeof context.pending_text !== 'string' || context.pending_text.length > 2000)) throw new Error('context pending_text is invalid');
  const history = Array.isArray(context.history) ? context.history.slice(-12) : [];
  if (history.some((turn) => !turn || !['user','assistant'].includes(turn.role) || typeof turn.content !== 'string' || turn.content.length > 2000)) throw new Error('context history is invalid');
  return { items: context.items.map((item) => ({ ...item })), pending_text: context.pending_text ?? '', history };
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

export async function conversationTurn(input, catalog, provider) {
  if (!input || typeof input.message !== 'string') throw new Error('message is required');
  const message = input.message.trim();
  if (!message || message.length > 2000) throw new Error('message must contain 1–2000 characters');
  const mode = input.mode ?? 'auto';
  if (!['auto','single','basket'].includes(mode)) throw new Error('message calculation mode is unsupported');
  const context = validateContext(input.context);
  const lower = message.toLocaleLowerCase('ru-RU');
  const changedQuantity = parseQuantity(message);
  const isQuantityEdit = changedQuantity && /колич|измен|замени|вместо|увелич|уменьш|сделай|поставь|давай\s+\d/u.test(lower);

  if (isQuantityEdit && context.items.length) {
    // In a multi-item edit, identify the item named before the edited quantity
    // (e.g. "измени количество яиц до 90 штук, молоко оставь как было").
    const quantityPosition = lower.indexOf(String(changedQuantity.rawAmount).replaceAll(',', '.'));
    const targetHint = quantityPosition >= 0 ? message.slice(0, quantityPosition) : message;
    const target = matchingContextItem(context.items, targetHint) ?? matchingContextItem(context.items, message);
    if (!target) return clarificationResponse(context, message, 'Какую позицию изменить? Уточните товар из текущей корзины.');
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
      context.items.push(...needs.map((text) => ({ request_id: randomUUID(), text })));
      context.pending_text = '';
    } else if (context.pending_text) {
      const combined = `${context.pending_text} ${message}`.trim();
      if (isCompleteNeed(combined)) {
        context.items.push({ request_id: randomUUID(), text: combined });
        context.pending_text = '';
      } else {
        context.pending_text = combined.slice(0, 2000);
        return clarificationResponse(context, message, 'Уточните одновременно товар и количество, например: «молоко пастеризованное 3,2%, 5 л».');
      }
    } else if (context.items.length && !changedQuantity) {
      const target = matchingContextItem(context.items, message);
      if (!target) return clarificationResponse(context, message, 'К какой позиции относится уточнение? Назовите товар из текущей корзины.');
      target.text = `${target.text}; ${message}`.slice(0, 2000);
    } else {
      context.pending_text = message;
      if (changedQuantity && parts.length === 1 && !detectCategory(message) && typeof provider.suggestCategory === 'function') {
        const suggestion = await provider.suggestCategory({ text: message });
        if (suggestion) return { ...clarificationResponse(context, message, 'Уточните категорию товара. Вы имеете в виду «' + suggestion.category + '»? Напишите название категории для подтверждения.'), provider: suggestion.source };
      }
      return clarificationResponse(context, message, 'Уточните товар и количество для закупки, например: «Яйцо куриное С1, 45 штук».');
    }
  }

  // Mandatory single-item rules; supplier terms apply only to full baskets.
  if (context.items.length === 1 && mode !== 'basket') {
    const item = context.items[0];
    const quote = item.quantity !== undefined
      ? await recalculateQuantity(item, catalog, provider)
      : await quoteOne(item, catalog, provider);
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
    const assistantMessage = quote.explanation + (success ? ' Одна позиция: доставка и минимальная сумма заказа не учитываются.' : '');
    appendHistory(context, message, assistantMessage);
    return { status: success ? 'updated' : 'no_feasible_basket', calculation_mode: 'single', single_quote: quote, assistant_message: assistantMessage, context, basket, provider: quote.provider };
  }
  const basket = await optimizeBasket(context.items, catalog, provider);
  const assistantMessage = basket.status === 'optimal'
    ? `Корзина пересчитана: ${basket.lines.length} позиций, итог ${basket.total_rub} ₽.`
    : basket.constraint_explanation ?? 'Полную корзину по текущим ограничениям собрать не удалось. Уточните количество, характеристики или допустимую замену.';
  appendHistory(context, message, assistantMessage);
  return { status: basket.status === 'optimal' ? 'updated' : 'no_feasible_basket', calculation_mode: 'basket', assistant_message: assistantMessage, context, basket };
}
