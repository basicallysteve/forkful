import { findRawColors } from './rawColors';

const hits = (src: string, path = 'src/app/index.tsx') => findRawColors(src, path).map((h) => h.match);

describe('findRawColors (app)', () => {
  it('flags hex colours', () => {
    expect(hits(`const c = '#fff';`)).toEqual(['#fff']);
    expect(hits(`<View className="bg-[#10b981]" />`)).toEqual(['#10b981']);
  });

  it('flags rgb(), rgba() and hsl()', () => {
    expect(hits(`style={{ color: 'rgba(0, 0, 0, 0.5)' }}`)).toEqual(['rgba(0, 0, 0, 0.5)']);
    expect(hits(`const c = 'hsl(10 20% 30%)';`)).toEqual(['hsl(10 20% 30%)']);
  });

  it('flags named colours in quoted values and tailwind palette classes', () => {
    expect(hits(`style={{ backgroundColor: 'white' }}`)).toEqual(["'white'"]);
    expect(hits(`<Text className="mt-2 text-neutral-600" />`)).toEqual(['text-neutral-600']);
    expect(hits(`<View className="bg-white p-6" />`)).toEqual(['bg-white']);
  });

  it('allows fork tokens, ordinary words and the generated token file', () => {
    expect(hits(`<View className="bg-fork-bg text-fork-text border-fork-border" />`)).toEqual([]);
    expect(hits(`const note = 'Sign in to see your white-listed log';`)).toEqual([]);
    expect(findRawColors(`'fork-bg': '#f8fafc'`, 'src/theme/tokens.generated.ts')).toEqual([]);
  });

  it('reports the line number', () => {
    expect(findRawColors(`a\nb '#abc'`, 'src/x.ts')[0].line).toBe(2);
  });
});
