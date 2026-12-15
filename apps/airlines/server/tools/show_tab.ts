import { z } from "zod";
import { md, screenTool } from "./kit.ts";

export default screenTool({
  name: "show_tab",
  description: md`Switch the screen to a tab when the topic changes.`,
  input: z.strictObject({ tab: z.enum(["book", "manage", "support"]) }),
});
