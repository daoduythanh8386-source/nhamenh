// Nối tới Google Gemini (bản miễn phí). Đổi dịch vụ AI khác: viết một hàm cùng kiểu Ask rồi thay ở index.ts.
import { ApiError, ThinkingLevel, type GoogleGenAI } from 'npm:@google/genai@3.12.0';
import { AskLimitError, type Ask } from './core.ts';

export const geminiAsk = (client: GoogleGenAI, model: string): Ask => async (system, messages) => {
  try {
    const r = await client.models.generateContent({
      model,
      contents: messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
      config: { systemInstruction: system, maxOutputTokens: 4000, thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } },
    });
    if (r.text) return r.candidates?.[0]?.finishReason === 'MAX_TOKENS' ? `${r.text}\n(Câu trả lời bị cắt vì quá dài.)` : r.text;
    if (r.promptFeedback?.blockReason || r.candidates?.[0]?.finishReason === 'SAFETY') return 'Mình không trả lời được câu này. Bạn thử hỏi cách khác nhé.';
    return '';
  } catch (e) {
    if (e instanceof ApiError && e.status === 429) throw new AskLimitError();
    // Thông báo gốc của Google có thể chứa nội dung gửi đi, nên chỉ ghi mã lỗi.
    throw new Error(e instanceof ApiError ? `Gemini ${e.status}` : 'Gemini: không kết nối được');
  }
};
