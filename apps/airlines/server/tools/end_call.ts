import { z } from "zod";
import { md, screenTool } from "./kit.ts";

export default screenTool({
  name: "end_call",
  description: md`
    End the conversation, only after the traveler said goodbye or is done, and
    after your own short goodbye.
  `,
  input: z.strictObject({}),
});
