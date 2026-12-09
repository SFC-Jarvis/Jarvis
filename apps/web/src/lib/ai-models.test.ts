import { modelName, otherProvider, PROVIDER_INFO } from './ai-models';

describe('modelName', () => {
  it('Gemini のモデルは、単語の頭を大文字にして読みやすくする', () => {
    expect(modelName('google/gemini-3.5-flash-lite')).toBe('Gemini 3.5 Flash Lite');
    expect(modelName('google/gemini-3.5-pro')).toBe('Gemini 3.5 Pro');
  });
  it('Ollama のモデルは、そのままの名前（タグつき）', () => {
    expect(modelName('ollama/qwen3.5:9b')).toBe('qwen3.5:9b');
  });
  it('ないとき・形が違うとき', () => {
    expect(modelName(null)).toBeNull();
    expect(modelName('something')).toBe('something');
  });
});

describe('PROVIDER_INFO と otherProvider', () => {
  it('どちらの AI にも、良いところと気をつけることがある', () => {
    for (const info of Object.values(PROVIDER_INFO)) {
      expect(info.pros.length).toBeGreaterThan(0);
      expect(info.cons.length).toBeGreaterThan(0);
    }
  });
  it('もう一方の AI', () => {
    expect(otherProvider('google')).toBe('ollama');
    expect(otherProvider('ollama')).toBe('google');
  });
});
