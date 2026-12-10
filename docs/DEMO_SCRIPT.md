# Casha 2-minute demo script

Pitch line: **"Don't check the screenshot. Wait for Casha."**

**Before you film**
- Deploy with your Paystack **test** key and the webhook URL set (see the README checklist), then
  `/start` the bot with a fresh shop so you have a Casha account number.
- Rehearse one transfer first: pay ₦85,000 into the shop's account from Paystack's demo bank
  (test mode) and check that the ping arrives. If it doesn't, use the backup below.
- **Backup:** `/sim_credit 85000 CHINEDU OKAFOR GTBank` gives the same ping. Casha deletes the
  command from the chat so it doesn't show in the recording.
- Figures: the ₦7.56m Ogun arrest was reported by police on 8 Dec 2026 (iron rods and binding
  wire). If you quote NIBSS's ₦25.85bn, call it "digital payment fraud in 2025", not fake alerts
  only. Drop the 13% figure; no source was found for it.
- Have one made-up "Transfer Successful" screenshot ready for the ❌ scene. Make it yourself for
  the demo; don't use a real customer's receipt.
- Optional: `npm run seed-demo -- <your Telegram user id>` adds sample past sales so the chart isn't
  empty. Those records are made up.

| Time | On screen | What happens |
|------|-----------|--------------|
| 0:00–0:15 | The ₦7.56m Ogun headline | "Customer say 'I don send am'. You go release goods?" |
| 0:15–0:35 | Forward the fake screenshot | ❌ "This money no land for your Casha account. No release goods o." |
| 0:35–1:00 | On a laptop, Paystack's demo bank sends ₦85,000 to the shop's Casha account | The phone pings: 💰 "₦85,000 from CHINEDU OKAFOR don land… Release goods." Tap **🧾 Na sale**, reply "2 bag cement", and it's linked. |
| 1:00–1:35 | Pidgin voice note: "Mama Ngozi carry 3 paint for credit, 15k, she go pay Friday" | Tap ✅ Save. Ask "Who dey owe me?" (PIN if asked) and tap ✍️ Remind Mama Ngozi for a message to forward. |
| 1:35–1:50 | "Wetin I sell today?" | Totals and the chart. |
| 1:50–2:00 | Closing card | "Casha: no credit, no goods." Next: pay links per order, WhatsApp, same-day payout. |

Tip: send `/pidgin` once before filming if you want every reply in Pidgin.
