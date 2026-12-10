# Casha 2-minute demo script

Record your phone screen with the Casha chat open. Everything below runs in **test mode**:
the "money" comes from the hidden `/sim_credit` command, which Casha deletes from the chat
as soon as it runs, so it does not show in the recording. Send it a few seconds before you
need the credit, or record that part off camera.

**Before you film**
- Check the news figures in the opening (₦7.56m, the Ogun arrest, and any NIBSS fraud figure)
  against the original reports. They came from the project brief and I have not verified them.
- Run `/pidgin` once if you want every reply in Pidgin regardless of what you type.
- Optional: `npm run seed-demo -- <your Telegram user id>` adds a few past days of sample sales,
  so the "this week" chart is not empty. Those records are made up; say so if anyone asks.
- Prepare two receipt screenshots on your phone: one that will NOT match the feed (for the ❌
  scene), and one for ₦85,000 from CHINEDU OKAFOR that will match. Use test receipts you made
  for the demo, clearly not a real customer's.

| Time | On screen | What you do / say |
|------|-----------|-------------------|
| 0:00 | Headline about a vendor losing ₦7.56m to fake alerts (verify first) | "Fake transfer alerts cost Nigerian vendors millions. Casha stops that, right inside Telegram." |
| 0:15 | Forward the non-matching receipt screenshot | Casha reads it and replies ❌ "I no see this money for your account. No release goods o." Point at the ❌. |
| 0:45 | (Off camera: `/sim_credit 85000 CHINEDU OKAFOR GTBank at=14:14`) Forward the matching receipt, or type "Chinedu say e don send 85k" | ✅ "₦85,000 from CHINEDU OKAFOR don enter 2:14pm. Release goods." It saves the sale and asks what was bought. Reply "2 bag cement" to link it. |
| 1:10 | Send a Pidgin voice note: "Mama Ngozi carry 3 paint for credit, 15k, she go pay Friday" | Casha shows what it heard and a credit card with ✅ Save / ✏ Edit. Tap Save. Then ask "Who dey owe me?" (enter your PIN if asked), tap ✍️ Remind Mama Ngozi to get a reminder you can forward. |
| 1:35 | Type "Wetin I sell today?" | Enter your PIN if asked. Casha replies with paid, credit and still-owed totals plus the chart. |
| 1:50 | Closing card | "Casha: no credit, no goods. Your shop money, for your language." Next: live bank feeds and WhatsApp. |

**Tips**
- `at=HH:MM` on `/sim_credit` sets the credit's arrival time in Lagos time, so the ✅ line says
  the time you want. Without it the credit lands "now".
- Add `ref=FT123...` to `/sim_credit` if your test receipt shows a reference; Casha then matches
  on the reference too, and a second check of the same receipt gets the duplicate warning.
- For a clean take, start from a fresh shop: stop the bot, delete the database file (or point
  `DATABASE_PATH` at a new file), start again and run `/start`.
