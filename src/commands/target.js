import { parseUserId } from "../security/access.js";

export async function repliedUserId(ctx) {
  const message = ctx.message;
  if (!message?.reference?.messageId) return null;
  const selfId = ctx.app?.client?.user?.id ?? null;
  const direct = message.mentions?.repliedUser?.id ?? message.channel?.messages?.cache?.get?.(message.reference.messageId)?.author?.id ?? null;
  const authorId = direct ?? (typeof message.fetchReference === "function"
    ? await Promise.resolve().then(() => message.fetchReference()).then((replied) => replied?.author?.id ?? null).catch(() => null)
    : null);
  return authorId && authorId !== selfId ? authorId : null;
}

export async function targetOf(ctx) {
  if (ctx.argv.length) {
    return { id: parseUserId(ctx.argv[0]), from: "argument" };
  }
  const replied = await repliedUserId(ctx);
  return replied ? { id: replied, from: "reply" } : { id: ctx.user.id, from: "self" };
}
