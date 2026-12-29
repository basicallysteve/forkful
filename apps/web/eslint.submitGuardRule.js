// A file with a form must use useSubmitGuard (#887). A same-tick double submit is otherwise
// possible, because state alone is only read after React re-renders.
// Files that predate the rule are listed in eslint.submitGuardBaseline.js; the list only shrinks.
const HOOK = 'useSubmitGuard'
const HOOK_SOURCE = '@/hooks/useSubmitGuard'

const onBaseline = (filename, baseline) => {
  const path = filename.replace(/\\/g, '/')
  return baseline.some((entry) => path === entry || path.endsWith(`/${entry}`))
}

const attrName = (node) => (node.name.type === 'JSXIdentifier' ? node.name.name : null)

/** @type {import('eslint').Rule.RuleModule} */
export default {
  meta: {
    type: 'problem',
    schema: [
      {
        type: 'object',
        properties: { baseline: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
      },
    ],
    messages: {
      missingGuard: `This file has a form (<form>, onSubmit or type="submit") but does not call ${HOOK} from ${HOOK_SOURCE}. See src/views/Food/Store.tsx.`,
      staleBaseline: `This file uses ${HOOK}, so remove it from eslint.submitGuardBaseline.js.`,
    },
  },
  create(context) {
    const baseline = context.options[0]?.baseline ?? []
    let localName = null
    let hasForm = false
    let usesHook = false

    return {
      ImportDeclaration(node) {
        if (node.source.value !== HOOK_SOURCE) return
        for (const s of node.specifiers) {
          if (s.type === 'ImportSpecifier' && s.imported.name === HOOK) localName = s.local.name
        }
      },
      CallExpression(node) {
        if (localName && node.callee.type === 'Identifier' && node.callee.name === localName) usesHook = true
      },
      JSXOpeningElement(node) {
        if (node.name.type === 'JSXIdentifier' && node.name.name === 'form') hasForm = true
      },
      JSXAttribute(node) {
        const name = attrName(node)
        if (name === 'onSubmit') hasForm = true
        if (name === 'type' && node.value?.type === 'Literal' && node.value.value === 'submit') hasForm = true
      },
      'Program:exit'(node) {
        const listed = onBaseline(context.filename, baseline)
        if (listed && usesHook) context.report({ node, messageId: 'staleBaseline' })
        else if (!listed && hasForm && !usesHook) context.report({ node, messageId: 'missingGuard' })
      },
    }
  },
}
