// Nối tới Claude. Đổi dịch vụ AI khác: viết một hàm cùng kiểu Ask rồi thay ở index.ts.
import type Anthropic from 'npm:@anthropic-ai/sdk@1.25.0';
import type { Ask } from './core.ts';

export const claudeAsk = (client: Anthropic, model: string): Ask => async (system, messages) => {
  const r = await client.messages.create({ model, max_tokens: 4000, output_config: { effort: 'low' }, system, messages });
  if (r.stop_reason === 'refusal') return 'Mình không trả lời được câu này. Bạn thử hỏi cách khác nhé.';
  const text = r.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
  return r.stop_reason === 'max_tokens' && text ? `${text}\n(Câu trả lời bị cắt vì quá dài.)` : text;
};
