import readline from "node:readline";

export function listenConsole({ screen, commands }) {
  if (!process.stdin.isTTY && process.env.YABUJIN_CONSOLE !== "1") {
    return null;
  }
  const input = readline.createInterface({ input: process.stdin, terminal: false });
  input.on("line", (line) => {
    const text = line.trim();
    if (!text) {
      return;
    }
    const [name, ...args] = text.split(/\s+/);
    const key = name.toLowerCase();
    const command = Object.hasOwn(commands, key) ? commands[key] : null;
    if (!command) {
      screen.info(`commande inconnue « ${name} » · tape « aide »`);
      return;
    }
    Promise.resolve()
      .then(() => command(args))
      .catch((error) => screen.event("error", "console", name, String(error?.message ?? error).slice(0, 160), "error"));
  });
  return input;
}
