import { z } from "zod";
import { airlineInfo, TOPICS, type Topic } from "../policy.ts";
import { action, md } from "./kit.ts";

export default action({
  name: "airline_info",
  description: md`
    Soniox Air's facts: where it flies, the rules and the policy. The only source
    for them; look a topic up before stating it. what_can_change_in_this_app
    is only for confirmed bookings, never for comparing flights in a draft.
    Topics: ${Object.keys(TOPICS).join(", ")}.
  `,
  input: z.strictObject({
    topic: z.enum(Object.keys(TOPICS) as [Topic, ...Topic[]]),
    query: z.string().max(60).optional().describe("For destinations: a city, airport, IATA code, country or region, in English"),
  }),
  run: (_s, _sandbox, i) => ({ say: airlineInfo(i.topic, i.query), show: null }),
});
