export interface Logger {
  info(message: string, fields?: Record<string, unknown>): void;
  error(message: string, fields?: Record<string, unknown>): void;
}

function write(level: "info" | "error", message: string, fields?: Record<string, unknown>) {
  const payload = JSON.stringify({
    level,
    message,
    ...fields,
    time: new Date().toISOString(),
  });
  process.stderr.write(payload + "\n");
}

export function createLogger(): Logger {
  return {
    info(message, fields) {
      write("info", message, fields);
    },
    error(message, fields) {
      write("error", message, fields);
    },
  };
}
