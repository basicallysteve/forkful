import { extractTokens, renderTokensFile } from './generateTokens';

const FIXTURE = `
$tints: (danger 239 68 68), (warning 245 158 11);
@mixin light-vars { --fork-bg: #f8fafc; --fork-text: #0f172a; --accent-hover: red; }
@mixin dark-vars { --fork-bg: #061812; --fork-text: #ecfdf5; }
@mixin tint($a) { @each $name, $r, $g, $b in $tints { --fork-#{$name}-bg: rgba(#{$r}, #{$g}, #{$b}, #{$a}); } }
:root { @include light-vars; @include tint(0.1); --fork-info: #06b6d4; }
@media (prefers-color-scheme: dark) { :root { @include dark-vars; } }
html[data-theme='dark'] { @include dark-vars; @include tint(0.2); }
`;

describe('extractTokens', () => {
  it('reads only --fork-* variables, light from :root and dark from the dark theme', () => {
    const { light, dark } = extractTokens(FIXTURE);
    expect(light['fork-bg']).toBe('#f8fafc');
    expect(dark['fork-bg']).toBe('#061812');
    expect(light).not.toHaveProperty('accent-hover');
  });

  it('expands mixins and interpolation, and fills dark with shared light values', () => {
    const { light, dark } = extractTokens(FIXTURE);
    expect(light['fork-danger-bg']).toBe('rgba(239, 68, 68, 0.1)');
    expect(dark['fork-danger-bg']).toBe('rgba(239, 68, 68, 0.2)');
    expect(dark['fork-info']).toBe('#06b6d4');
  });

  it('changes the output when one variable changes', () => {
    const changed = extractTokens(FIXTURE.replace('#f8fafc', '#ffffff'));
    expect(changed.light['fork-bg']).toBe('#ffffff');
    expect(renderTokensFile(changed)).not.toBe(renderTokensFile(extractTokens(FIXTURE)));
  });

  it('throws when there is no dark theme', () => {
    expect(() => extractTokens(':root { --fork-bg: #fff; }')).toThrow(/dark/);
  });
});

describe('renderTokensFile', () => {
  it('marks the file generated and is deterministic', () => {
    const tokens = extractTokens(FIXTURE);
    const out = renderTokensFile(tokens);
    expect(out).toContain('@generated');
    expect(out).toContain("'fork-bg': '#f8fafc'");
    expect(renderTokensFile(tokens)).toBe(out);
  });
});
