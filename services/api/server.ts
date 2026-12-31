import "dotenv/config";
import { app } from "./app.js";
app.listen(
  Number(process.env.PORT || 4000),
  process.env.CM_MODE === "emulator" ? "127.0.0.1" : "0.0.0.0",
);
