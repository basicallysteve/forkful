// Local ESLint rules for the Expo app (#853). Both came out of app QA (#669, #670).
const SCROLL_CONTAINERS = new Set(['ScrollView', 'FlatList', 'SectionList', 'KeyboardAwareScrollView']);

const hasProp = (opening, propName) =>
  opening.attributes.some((a) => a.type === 'JSXAttribute' && a.name.type === 'JSXIdentifier' && a.name.name === propName);

const elementName = (opening) => (opening.name.type === 'JSXIdentifier' ? opening.name.name : null);

module.exports = {
  rules: {
    // Every TextInput needs an explicit maxLength: without it a long paste spills out of the box or is rejected by
    // the API later (#669). A `{...rest}` spread does NOT count: it cannot be checked, so name maxLength explicitly.
    // Escape hatch: `// eslint-disable-next-line forkful/text-input-max-length -- <reason>`.
    'text-input-max-length': {
      meta: { type: 'problem', schema: [], messages: { missing: 'TextInput needs a maxLength prop (see the web field or API limit).' } },
      create: (context) => ({
        JSXOpeningElement(node) {
          if (elementName(node) === 'TextInput' && !hasProp(node, 'maxLength')) context.report({ node, messageId: 'missing' });
        },
      }),
    },
    // A scroll container that holds a TextInput must set keyboardShouldPersistTaps, or the first tap on a button while
    // the keyboard is open only dismisses the keyboard (#670). Covers ScrollView, FlatList, SectionList and
    // KeyboardAwareScrollView (a prop on all of them). Limit: only a TextInput in the same JSX subtree (including inline
    // renderItem callbacks) is seen; an input inside a separate component rendered by the scroll container is not.
    // Escape hatch: `// eslint-disable-next-line forkful/scroll-input-persist-taps -- <reason>` above the scroll element.
    'scroll-input-persist-taps': {
      meta: { type: 'problem', schema: [], messages: { missing: '{{name}} contains a TextInput, so it needs keyboardShouldPersistTaps ("handled" or "always").' } },
      create: (context) => {
        const reported = new Set();
        return {
          JSXOpeningElement(node) {
            if (elementName(node) !== 'TextInput') return;
            for (const ancestor of context.sourceCode.getAncestors(node)) {
              if (ancestor.type !== 'JSXElement') continue;
              const opening = ancestor.openingElement;
              const name = elementName(opening);
              if (!SCROLL_CONTAINERS.has(name) || hasProp(opening, 'keyboardShouldPersistTaps') || reported.has(opening)) continue;
              reported.add(opening);
              context.report({ node: opening, messageId: 'missing', data: { name } });
            }
          },
        };
      },
    },
  },
};
