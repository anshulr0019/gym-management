const encoder = new TextEncoder();

function encoded(value: string) {
  const bytes = encoder.encode(value);
  return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
}

export async function sendSmtp(to: string, from: string, apiKey: string, code: string, html: string) {
  const connection = await Deno.connectTls({ hostname: "smtp.resend.com", port: 465 });
  const timer = setTimeout(() => { try { connection.close(); } catch { /* Closed already. */ } }, 3400);
  const decoder = new TextDecoder();
  const buffer = new Uint8Array(4096);
  let pending = "";
  async function reply(expected: number[]) {
    for (;;) {
      const end = pending.indexOf("\r\n");
      if (end >= 0) {
        const line = pending.slice(0, end);
        pending = pending.slice(end + 2);
        if (/^\d{3} /.test(line)) {
          if (!expected.includes(Number(line.slice(0, 3)))) throw new Error("SMTP rejected the message.");
          return;
        }
      } else {
        const count = await connection.read(buffer);
        if (count === null || pending.length > 12_000) throw new Error("Incomplete SMTP response.");
        pending += decoder.decode(buffer.subarray(0, count), { stream: true });
      }
    }
  }
  async function command(text: string, expected: number[]) {
    const bytes = encoder.encode(text + "\r\n");
    let written = 0;
    while (written < bytes.length) written += await connection.write(bytes.subarray(written));
    await reply(expected);
  }
  try {
    await reply([220]);
    await command("EHLO kd-fitness", [250]);
    await command(`AUTH PLAIN ${btoa(`\0resend\0${apiKey}`)}`, [235]);
    await command(`MAIL FROM:<${from}>`, [250]);
    await command(`RCPT TO:<${to}>`, [250, 251]);
    await command("DATA", [354]);
    const boundary = "kd-message-otp";
    const body = [
      `From: KD Fitness Gym <${from}>`, `To: <${to}>`, "Subject: Your KD Fitness sign-in code", "MIME-Version: 1.0",
      `Content-Type: multipart/alternative; boundary="${boundary}"`, "",
      `--${boundary}`, "Content-Type: text/plain; charset=utf-8", "", `Your KD Fitness sign-in code is ${code}.`, "",
      `--${boundary}`, "Content-Type: text/html; charset=utf-8", "Content-Transfer-Encoding: base64", "",
      ...(encoded(html).match(/.{1,76}/g) ?? []), `--${boundary}--`, ".",
    ].join("\r\n");
    await command(body, [250]);
  } finally {
    clearTimeout(timer);
    try { connection.close(); } catch { /* Closed on timeout. */ }
  }
}
