/* eslint-disable @typescript-eslint/no-require-imports */
import { RuleTester } from 'eslint';

const plugin = require('./forkful');

const ruleTester = new RuleTester({
  languageOptions: { ecmaVersion: 2022, sourceType: 'module', parserOptions: { ecmaFeatures: { jsx: true } } },
});

ruleTester.run('text-input-max-length', plugin.rules['text-input-max-length'], {
  valid: [
    '<TextInput maxLength={50} value={v} />',
    '<TextInput value={v} maxLength={LIMITS.name} onChangeText={set} />',
    '<input value={v} />',
    '<Other />',
  ],
  invalid: [
    { code: '<TextInput value={v} />', errors: [{ messageId: 'missing' }] },
    // A spread may or may not carry maxLength; it cannot be checked, so it does not count.
    { code: '<TextInput {...rest} value={v} />', errors: [{ messageId: 'missing' }] },
    { code: '<View><TextInput /><TextInput maxLength={5} /></View>', errors: [{ messageId: 'missing' }] },
  ],
});

ruleTester.run('scroll-input-persist-taps', plugin.rules['scroll-input-persist-taps'], {
  valid: [
    '<ScrollView keyboardShouldPersistTaps="handled"><TextInput maxLength={5} /></ScrollView>',
    '<ScrollView><Text>no inputs</Text></ScrollView>',
    '<View><TextInput maxLength={5} /></View>',
    '<FlatList data={d} renderItem={() => <Text />} />',
    '<ScrollView keyboardShouldPersistTaps="always"><View><TextInput /></View></ScrollView>',
  ],
  invalid: [
    { code: '<ScrollView><TextInput /></ScrollView>', errors: [{ messageId: 'missing', data: { name: 'ScrollView' } }] },
    { code: '<ScrollView><View><Row><TextInput /></Row></View></ScrollView>', errors: [{ messageId: 'missing', data: { name: 'ScrollView' } }] },
    // Reported once per scroll container, however many inputs it holds.
    { code: '<ScrollView><TextInput /><TextInput /></ScrollView>', errors: [{ messageId: 'missing' }] },
    { code: '<FlatList data={d} renderItem={() => <TextInput />} />', errors: [{ messageId: 'missing', data: { name: 'FlatList' } }] },
    { code: '<SectionList sections={s} renderItem={() => <TextInput />} />', errors: [{ messageId: 'missing', data: { name: 'SectionList' } }] },
    { code: '<KeyboardAwareScrollView><TextInput /></KeyboardAwareScrollView>', errors: [{ messageId: 'missing', data: { name: 'KeyboardAwareScrollView' } }] },
    // Nested: the inner one has the prop, the outer one does not.
    { code: '<ScrollView><ScrollView keyboardShouldPersistTaps="handled"><TextInput /></ScrollView></ScrollView>', errors: [{ messageId: 'missing' }] },
  ],
});
