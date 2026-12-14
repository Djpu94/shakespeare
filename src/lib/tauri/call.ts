import { invoke, type InvokeArgs } from "@tauri-apps/api/core";

import {
  isAppError,
  type AppErrorPayload,
  type CommandArgs,
  type CommandName,
  type CommandResult,
} from "../../types/backend";

/**
 * `invoke` tipado según `BackendCommands`. Los errores se normalizan siempre a
 * `AppErrorPayload`, aunque el fallo no venga del backend (p. ej. IPC caído).
 */
export async function call<C extends CommandName>(
  command: C,
  args: CommandArgs<C>,
): Promise<CommandResult<C>> {
  try {
    return await invoke<CommandResult<C>>(command, args as InvokeArgs);
  } catch (error) {
    throw toAppError(error);
  }
}

export function toAppError(error: unknown): AppErrorPayload {
  if (isAppError(error)) return error;
  const message = error instanceof Error ? error.message : String(error);
  return { kind: "internal", message };
}
