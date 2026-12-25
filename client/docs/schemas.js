/*
 * A Swagger UI plugin that shows each schema as a plain table: field, type, meaning and example.
 * It replaces Swagger UI's own schema tree, in the "Schema" tab of a response and in the list at the bottom.
 */
const REF = '#/components/schemas/';

export const cleanSchemas = (spec) => ({ React }) => {
  const h = React.createElement;
  const follow = (s) => (s?.$ref ? spec.components.schemas[s.$ref.slice(REF.length)] : s) || {};
  const typesOf = (s) => [].concat(s.type || []);

  /* "array of string", "date-time", "string or number". Null is shown apart, in canBeNull. */
  function typeName(raw) {
    const s = follow(raw);
    if (s.enum) return s.enum.map((v) => JSON.stringify(v)).join(' or ');
    const names = typesOf(s).filter((t) => t !== 'null').map((t) => {
      if (t === 'array') return s.prefixItems ? `[${s.prefixItems.map(typeName).join(', ')}]` : `array of ${typeName(s.items || {})}`;
      return t === 'string' && s.format ? s.format : t;
    });
    return names.join(' or ') || 'any';
  }

  const canBeNull = (s) => typesOf(s).includes('null') && typesOf(s).length > 1;

  /* The fields inside a schema, looking through arrays and maps: [name, schema, required] */
  function fieldsOf(raw) {
    const s = follow(raw);
    if (s.properties) return Object.entries(s.properties).map(([k, v]) => [k, v, (s.required || []).includes(k)]);
    if (s.items) return fieldsOf(s.items);
    if (s.additionalProperties?.type) return fieldsOf(s.additionalProperties);
    return [];
  }

  /* Just enough Markdown for our descriptions: `code` and [links](address) */
  const text = (md = '') => md.split(/(`[^`]+`|\[[^\]]+\]\([^)]+\))/).map((part, i) => {
    if (part.startsWith('`')) return h('code', { key: i }, part.slice(1, -1));
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
    return link ? h('a', { key: i, href: link[2] }, link[1]) : part;
  });

  function example(s) {
    const v = s.examples?.[0];
    if (v === undefined || v === null) return null;
    const out = typeof v === 'string' ? v : JSON.stringify(v);
    return out.length > 44 ? null : h('code', null, out);
  }

  function Row({ name, schema, required, depth, startOpen = false }) {
    const [open, setOpen] = React.useState(startOpen);
    const s = follow(schema);
    const inner = fieldsOf(s);
    return h(React.Fragment, null,
      h('tr', { className: `depth-${Math.min(depth, 4)}` },
        h('th', { scope: 'row' },
          inner.length
            ? h('button', { type: 'button', 'aria-expanded': open, onClick: () => setOpen(!open) }, name)
            : h('span', null, name),
          !required && h('small', null, 'optional')),
        h('td', { className: 'type' }, typeName(s), canBeNull(s) && h('small', null, ' or null')),
        h('td', null, text(s.description)),
        h('td', { className: 'eg' }, example(s))),
      open && inner.map(([k, v, r]) => h(Row, { key: k, name: k, schema: v, required: r, depth: depth + 1 })));
  }

  function Fields({ schema }) {
    const fields = fieldsOf(schema);
    if (!fields.length) return h('p', { className: 'fields-none' }, text(follow(schema).description), ' ', typeName(schema));
    return h('div', { className: 'fields' }, h('table', null,
      h('thead', null, h('tr', null, ['Field', 'Type', 'Meaning', 'Example'].map((t) => h('th', { key: t, scope: 'col' }, t)))),
      h('tbody', null, fields.map(([k, v, r]) => h(Row, { key: k, name: k, schema: v, required: r, depth: 0, startOpen: fields.length === 1 })))));
  }

  const Schemas = () => h('section', { className: 'schema-list' },
    h('h2', null, 'Schemas'),
    h('p', null, 'The shape of each answer. Open one to see its fields.'),
    Object.entries(spec.components.schemas).map(([name, s]) => h('details', { key: name },
      h('summary', null, h('strong', null, name), h('span', null, text(s.description))),
      h(Fields, { schema: s }))));

  return {
    components: {
      OAS31Model: ({ schema }) => h(Fields, { schema: schema.toJS() }),
      OAS31Models: Schemas,
    },
  };
};
