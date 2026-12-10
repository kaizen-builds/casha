/** The parts of a grammY context a lane needs: which chat (or user) the update belongs to. */
export interface LaneCtx {
  chat?: { id: number };
  from?: { id: number };
}

/**
 * Runs each chat's updates in order, but chats in parallel. grammY's long polling waits for a handler to
 * finish before taking the next update, so without this one slow voice note or AI call holds up every shop.
 * Usage: `bot.on('message:text', (ctx) => lane(ctx, () => handle(ctx)))`. The handler returns at once;
 * the work continues in the chat's own lane.
 */
export function laneRunner(onError: (err: unknown) => void = (e) => console.error('[bot] update failed:', e)) {
  const lanes = new Map<number, Promise<void>>();
  return (ctx: LaneCtx, work: () => Promise<unknown>): void => {
      const id = ctx.chat?.id ?? ctx.from?.id ?? 0;
      const next: Promise<void> = (lanes.get(id) ?? Promise.resolve())
        .then(work)
        .then(
          () => undefined,
          (err) => onError(err),
        )
        .finally(() => {
          if (lanes.get(id) === next) lanes.delete(id);
        });
      lanes.set(id, next);
    };
}
