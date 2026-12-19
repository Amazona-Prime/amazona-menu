# AMAZONA Checkout (Sandbox Proof of Concept)

The cart on the AMAZONA menu site is sent straight to Square checkout, so customers don't have to choose their items again.

```
Menu site (GitHub Pages) ──cart──▶ Cloudflare Worker ──Square API──▶ Square-hosted checkout
                                   (holds the token,                       │
                                    checks prices with Square)             ▼
                                                                Order Manager / POS
```

- **The token is kept only in Cloudflare Secrets.** It is never in this repo, never in the web page, and never sent in chat.
- **The site's prices are never trusted.** The Worker reads prices from the Square catalogue every time. If they don't match, it stops and does not create a link.
- **Sandbox is the default.** Switching to Production requires Jan's approval first.

---

## Jan's steps (about 20 minutes, A$0)

### 1. Get a Square Sandbox token
1. Go to **developer.squareup.com** and sign in with the AMAZONA Square account.
2. Click **+ Create an application** and name it `AMAZONA Online Menu`.
3. Open the app and choose **Sandbox** at the top of the page.
4. Under **Credentials**, copy the **Sandbox Access Token**. It starts with `EAAA…`.
   - ⚠️ Don't send it to anyone, including Claude.

### 2. Create the Worker on Cloudflare (free)
1. Sign up at **dash.cloudflare.com** (free plan).
2. Go to **Workers & Pages → Create → Create Worker**.
3. Name it `amazona-checkout` and click **Deploy**.
4. Click **Edit code** and delete all the existing code.
5. Open https://github.com/Amazona-Prime/amazona-menu/blob/main/worker/worker.js, click **Copy raw file**, and paste it into the editor.
6. Click **Deploy**.
7. Note your Worker URL. It looks like `https://amazona-checkout.<name>.workers.dev`.

### 3. Add the settings (Settings → Variables and Secrets → Add)

| Name | Type | Value |
|---|---|---|
| `SQUARE_ACCESS_TOKEN` | **Secret** | the Sandbox token from step 1 |
| `ADMIN_KEY` | **Secret** | a long password you make up (used once, in step 4) |
| `SQUARE_ENV` | Text | `sandbox` |

Then click **Deploy** again.

### 4. Test
Open **https://amazona-prime.github.io/amazona-menu/checkout-test.html**

1. Paste the Worker URL and click **Check connection**. You should see `"square": "ok"`.
2. Enter the ADMIN_KEY and click **Copy test bowl into Sandbox**. You only do this once.
3. Click **Check price with Square**. You should see `"total": "14.95"`.
   - Copying the menu into Sandbox adds all 10 bowls, so you can test any bowl by SKU.
4. Click **Create Sandbox checkout**, then open the link.
   - Pay with Square's Sandbox test card. No money is charged.
5. Check the Sandbox Seller Dashboard (Sandbox tab → **Open** next to the test account) and confirm the order appears with a **Pickup** for the name you entered.

Send Claude a screenshot of the result. Don't include the token.

---

## How the menu site talks to the Worker (POS-independent)
The site sends **an SKU per item** (e.g. `AMZ-ACA-015-02`) and **option names** (e.g. `Pistachio Sauce`), not Square IDs.
When AMAZONA moves to a new POS, only `worker.js` needs to be rewritten. The menu page and the cart stay the same.

```json
{ "lines": [ { "sku": "AMZ-ACA-029-01", "quantity": 1, "modifiers": [ { "name": "Twist (Organic pure Acai & Vegan Coconut soft serve)" }, { "name": "Pistachio Sauce" } ] } ],
  "pickup": { "name": "Jan", "phone": "0400000000" }, "expected_total_cents": 1495, "idempotency_key": "…" }
```

- Single-choice lists that aren't selected are filled in automatically. Preparation becomes **Takeaway (With Lid)** for pickup, and the soft serve base uses Square's default.
- **Live on the menu now:** all 9 Signature bowls plus Build Your Bowl, every size and all 60 options. Their prices were checked against Square on 19 Dec 2026 and every one matched.
- **Turning it on:** set `CHECKOUT_API` in `index.html` to the Worker URL. While it is empty, the menu works the same as before.
- **Drinks and desserts (20 Dec 2026):** connected for all 75 items plus every size and option. A milk name that exists in two lists is sent with the list name, e.g. `{ "name": "Oat Milk", "list": "Milk Option (Full Cream standard) - Hot" }`.
  - Extra shot on the 6 iced coffees: the "Coffee Strength" list was added to them in Square on 20 Dec 2026 (approved by Jan), so every item and option now goes through direct checkout.
- End-to-end test: the real page generated 272 cart lines, and the Worker priced every one exactly the same as the page.

## Production test-case data (verified from Square on 1 Dec 2026)

| Item | ID | Price |
|---|---|---|
| V.I.A. – Original AÇAÍ Bowl · Starter | `4TC6HQ5XXCG57YDEPT5N4W34` | 11.95 |
| Twist (Organic pure Acai & Vegan Coconut soft serve) | `HSUBHH6WLA5GZ7KAYBP76ATU` | 0 |
| Takeaway (With Lid) | `YD4PJXR7QDVUY6FIJCNR5KGF` | 0 |
| Pistachio Sauce | `HDYNFB4EFKXGF3JF2LTMSKHZ` | 3.00 |
| **Total** | | **14.95** |

Location: AMAZONA Gordon `LDBQA6RWNF29Q`

## Checks the Worker makes before creating a link
- The item and option still exist, are not archived or sold out, and are not marked as unavailable at the store.
- An option belongs to that item, and single-choice lists (base, takeaway) allow only one pick.
- Quantities are 1–20, and options are within the limits Square allows.
- The order is placed 7:00–20:45 Sydney time. A scheduled pickup must be at least 10 minutes away.
- The total matches Square's. If not, the Worker returns `PRICE_CHANGED` along with the new prices.
- An idempotency key is used, so double-clicking does not create a duplicate order.
- GST is calculated by Square from the catalogue tax (inclusive).

## Not yet verified (needs real-world testing)
- **KDS routing and inventory deduction.** Sandbox has no real KDS. This needs a small real order in Production, which **requires Jan's approval first**.
- **Items with no location list.** V.I.A. has `present_at_all_locations=false` and no list of stores, but is sold through channels. The Worker does not block it. Square will make the final call in the Production test.
- **Webhooks.** The code is ready (it verifies the signature), but they will be switched on in Production.

## Troubleshooting

| Message | Cause | Fix |
|---|---|---|
| `SQUARE_UNAUTHORIZED` (401) | Sandbox token used with `SQUARE_ENV=production` (or the reverse), or the token was revoked | Check that the token and SQUARE_ENV match |
| `SQUARE_FORBIDDEN` (403) | The app lacks permission | Production needs ORDERS_WRITE, PAYMENTS_WRITE, ITEMS_READ |
| `ITEM_GONE` in Sandbox | The Sandbox menu hasn't been copied yet | Do step 4.2 |
| `Could not reach the Worker` | Wrong URL, or a site not on the allowed list is calling | Check the URL |

## Tests (for developers)
The Worker was tested offline with a mocked Square that uses real data from the AMAZONA catalogue. 27 cases passed, plus 266 end-to-end lines covering all bowls, drinks and desserts, including the price, sold-out options, a store that doesn't carry an item, a price mismatch, hours, a 401, CORS, the seed step and the webhook signature.
