import { CATEGORIES } from '../products.mjs';

export const EXTRACTION_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['category','quantity','unit','attributes','negativeAttributes','allowedSubstitutions','unresolvedConstraints'],
  properties: {
    category: { anyOf: [{ type: 'string', enum: CATEGORIES }, { type: 'null' }] },
    quantity: { type: 'number', exclusiveMinimum: 0 },
    unit: { type: 'string', enum: ['kg','g','l','ml','pcs','шт','кг','г','л','мл'] },
    attributes: {
      type: 'object', additionalProperties: false,
      properties: {
        kind: { type: 'string', enum: ['plant','dairy','butter','spread','cheese_product','mozzarella','suluguni'] },
        fatPercent: { type: 'number', minimum: 0, maximum: 100 }, lactoseFree: { type: 'boolean' },
        processing: { type: 'string', enum: ['pasteurized','ultra_pasteurized'] },
        form: { type: 'string', enum: ['monolith','brine'] },
        grain: { type: 'string', enum: ['wheat','rye','round','long'] },
        grade: { type: 'string', enum: ['highest','first','C0','C1'] },
        species: { type: 'string', enum: ['chicken','quail','turkey'] },
        shape: { type: 'string', enum: ['cherry','round','plum'] },
        productForm: { type: 'string', enum: ['fresh','canned'] },
        cut: { type: 'string', enum: ['breast','thigh'] },
        state: { type: 'string', enum: ['frozen','chilled'] },
        skinless: { type: 'boolean' },
        use: { type: 'string', enum: ['pizza','whipping'] },
        source: { type: 'string', enum: ['olive','sunflower'] },
        refinement: { type: 'string', enum: ['refined','unrefined'] },
        parboiled: { type: 'boolean' },
      },
    },
    negativeAttributes: { type: 'object', additionalProperties: { type: 'array', items: { anyOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }] } } },
    allowedSubstitutions: { type: 'object', additionalProperties: { type: 'array', items: { anyOf: [{ type: 'string' }, { type: 'number' }] } } },
    unresolvedConstraints: { type: 'array', items: { type: 'string' } },
  },
};

