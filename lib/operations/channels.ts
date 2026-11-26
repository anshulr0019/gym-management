export interface MessageChannel<Delivery> {
  send(message: { target: string; text: string; subject?: string }): Promise<Delivery>;
}
export class ClickToChatWhatsApp implements MessageChannel<string> {
  link(target: string, text: string) {
    const digits = target.replace(/\D/g, "");
    const phone = digits.length === 10 ? `91${digits}` : digits;
    return /^[1-9]\d{9,14}$/.test(phone) ? `https://wa.me/${phone}?${new URLSearchParams({ text })}` : "";
  }
  async send({ target, text }: { target: string; text: string }) {
    return this.link(target, text);
  }
}

export class EmailChannel implements MessageChannel<void> {
  async send({ target, text, subject }: { target: string; text: string; subject?: string }) {
    const { RESEND_API_KEY, AUTH_FROM_EMAIL } = process.env;
    if (!RESEND_API_KEY || !AUTH_FROM_EMAIL) throw new Error("Email delivery is unavailable.");
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST", headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: AUTH_FROM_EMAIL, to: [target], subject: subject ?? "KD Fitness", text }),
      signal: AbortSignal.timeout(3500),
    });
    await response.body?.cancel();
    if (!response.ok) throw new Error("Email was rejected.");
  }
}

export class WhatsAppCloudApi implements MessageChannel<never> {
  async send(): Promise<never> {
    throw new Error("WhatsApp Cloud is disabled. Use the free click-to-chat channel.");
  }
}
