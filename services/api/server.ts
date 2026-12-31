import "dotenv/config";
import { startupStage } from "./bootstrap.js";

try {
  const { getBackend } = await import("./app.js");
  const app = await getBackend();
  const server = app.listen(
    Number(process.env.PORT || 4000),
    process.env.CM_MODE === "emulator" ? "127.0.0.1" : "0.0.0.0",
  );
  server.on("error", () => {
    console.error("SERVER_START_FAILED");
    process.exitCode = 1;
  });
} catch (failure) {
  console.error(startupStage(failure) ?? "SERVER_START_FAILED");
  process.exitCode = 1;
}
