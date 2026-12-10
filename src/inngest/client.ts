import { EventSchemas, Inngest } from "inngest";

type YouifyEvents = {
  "transfer/match.requested": {
    data: {
      jobId: string;
      userId: string;
    };
  };
  "transfer/write.requested": {
    data: {
      jobId: string;
      userId: string;
    };
  };
};

export const inngest = new Inngest({
  id: "youify",
  isDev: process.env.NODE_ENV !== "production",
  schemas: new EventSchemas().fromRecord<YouifyEvents>(),
});
