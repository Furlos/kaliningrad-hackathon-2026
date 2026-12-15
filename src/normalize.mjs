const replacements = [
  [/(?<![\p{L}\p{N}])моцарел(?:а|ы|у|ой|е)(?![\p{L}\p{N}])/giu, ' моцарелла '],
  [/(?<![\p{L}\p{N}])в\s*\/\s*с(?![\p{L}\p{N}])/giu, ' высший сорт '],
  [/(?<![\p{L}\p{N}])ультрапаст\.?(?![\p{L}\p{N}])/giu, ' ультрапастеризованное '],
  [/(?<![\p{L}\p{N}])паст\.?(?![\p{L}\p{N}])/giu, ' пастеризованное '],
  [/(?<![\p{L}\p{N}])пшен\.?(?![\p{L}\p{N}])/giu, ' пшеничная '],
  [/(?<![\p{L}\p{N}])кур\.?(?![\p{L}\p{N}])/giu, ' куриное '],
  [/(?<![\p{L}\p{N}])охл\.?(?![\p{L}\p{N}])/giu, ' охлажденное '],
  [/(?<![\p{L}\p{N}])нераф\.?(?![\p{L}\p{N}])/giu, ' нерафинированное '],
  [/(?<![\p{L}\p{N}])раф\.?(?![\p{L}\p{N}])/giu, ' рафинированное '],
  [/(?<![\p{L}\p{N}])слив\.?(?![\p{L}\p{N}])/giu, ' сливочное '],
];

export function normalizeText(text) {
  if (typeof text !== 'string') throw new TypeError('Text must be a string');
  let value = text.normalize('NFKC').toLocaleLowerCase('ru-RU').replaceAll('ё', 'е');
  value = value.replace(/(?<=\d),(?=\d)/g, '.').replace(/[×✕]/g, ' x ');
  for (const [pattern, replacement] of replacements) value = value.replace(pattern, replacement);
  return value
    .replace(/[^\p{L}\p{N}.%]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

export function containsAny(text, patterns) {
  return patterns.some((pattern) => pattern.test(text));
}
