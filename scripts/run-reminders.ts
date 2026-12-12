import "dotenv/config";
import { runEventReminderJob } from "../src/server/notifications";
import { prisma } from "../src/lib/prisma";

async function main() {
  const result = await runEventReminderJob();
  console.log(
    `Reminder job complete: checked ${result.eventsChecked} event(s), created ${result.remindersCreated} reminder notification(s).`
  );
}

main()
  .catch((err) => {
    console.error("Reminder job failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
