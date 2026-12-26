// npm run dev: the server and the web app together, both watching. Stopping one stops both.
import { spawn } from "node:child_process";

const parts = ["server", "web"].map((name) => spawn("npm", ["run", "dev", "-w", name], { stdio: "inherit", shell: true }));
for (const part of parts) {
  part.on("exit", (code) => {
    for (const other of parts) other.kill();
    process.exitCode ??= code ?? 0;
  });
}
