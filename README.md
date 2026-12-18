# BookLoop

BookLoop is a React/Vite application.

## Development

Run the frontend:

```powershell
npm run dev
```

## GitHub Pages

The `faradah33/blockchainBookloopWeb3` repository deploys as a project site at
`https://faradah33.github.io/blockchainBookloopWeb3/`. The `Deploy BookLoop to
GitHub Pages` workflow builds the app, creates a `404.html` fallback for
client-side routes, and publishes `dist`. Set the repository Pages source to
GitHub Actions.

GitHub Pages hosts only the frontend; it does not run BookLoop's Node backend.
To enable authentication, catalog, orders, and Mao in the deployed site, host
the backend separately and set the repository Actions variable
`BOOKLOOP_API_BASE_URL` to its public HTTPS origin. Configure the backend
`BOOKLOOP_APP_ORIGIN` as `https://faradah33.github.io` and use secure
cross-origin cookie settings. Keep `GROQ_API_KEY` on the backend only; never
add it to a GitHub Actions variable exposed to the Vite build.
For a step-by-step Node.js deployment with persistent SQLite storage, see
[the backend deployment guide](docs/backend-deployment.md).

## Seller accounts, Phantom, and shared catalog

Seller login keeps the existing two-step flow: the backend verifies the
configured email and scrypt password hash, creates a short-lived login cookie,
and issues a single-use nonce after the seller explicitly connects Phantom.
The seller signs the fresh message in Phantom; the backend verifies the
Ed25519 signature and the wallet binding before creating a session. No
transaction is sent. The session ID is hashed in SQLite and is never returned
to browser JavaScript or stored in localStorage. Login challenges expire after
5 minutes, the email/password step after 10 minutes, and sessions after 8
hours.

Simpul Aksara is the only Seller-enabled shop. Admin can create additional
Simpul Aksara Seller accounts, set their initial password, and suspend or
reactivate them. A Seller account binds its Phantom wallet on first successful
signature. Suspended accounts cannot log in; suspension revokes active sessions
without deleting the shop's books or order history. Ruang Baca, Lembar Lama,
and Pustaka Kecil remain display-only until order fulfillment is modeled
per shop; the current order status belongs to the whole Buyer order. A later
login must use the account's bound wallet. Wallet replacement still requires
reauthentication and a new wallet signature.
Disconnecting Phantom revokes that browser session; logout revokes the backend
session.

The backend SQLite database is the shared source for the 84 simulated books,
shop profiles, and seller updates. `/api/catalog` supplies the Library and
Management overview. `/api/phantom/seller/catalog` requires a valid Simpul
Aksara Seller session and returns that Seller's shop data; its `PUT` route
saves only the authenticated shop. New Seller books enter the same `shop_books`
catalog as `pending` and are excluded by public catalog, wishlist, cart, and
checkout queries until an Admin approves them. Seller status is shown in the
Pengajuan Buku section; rejected books include the Admin's reason and return to
Pending when the Seller changes and resubmits them. Changes to an approved
book's reviewed details also require approval again. Existing catalog rows are
migrated as `approved`, preserving current valid books and shop ownership.
Every new or resubmitted book requires a real front-cover photo. Additional
JPEG, PNG, or WebP photos (up to 10 total, 5 MiB each) and one optional MP4 or
WebM video (up to 10 MiB) are stored as SQLite BLOBs in
`book_submission_media`, linked to the existing `(shop_id, book_id)` catalog
row. Total documentation is capped at 30 MiB per book. Seller previews are
loaded from persisted files, and only authenticated shop owners or Admins can
retrieve them; Admin review includes an image zoom view and playable video.
The first authenticated Simpul Aksara
session can import existing browser-side inventory/profile/activity data once.
Existing unchanged catalog books retain their Approved state; new or changed
book records received through this one-time import are submitted as Pending.
New shop seed entries are not re-added after a Seller deletes them.

The public Library displays the full public catalog ordered by publication year
(newest first) and title, with up to 18 books per page. Its pagination is applied
after search and filters.

All seeded books are fictional demo records and are labeled as simulated.
Their digital IDs and SHA-256 metadata hashes are identifiers, not blockchain
proof or evidence of real ownership. The seed contains no real orders or
transactions.

### Local configuration

Copy `.env.example` to `.env` (PowerShell: `Copy-Item .env.example .env`) and
set the following values:

- `BOOKLOOP_APP_ORIGIN`: exact browser origin, including scheme and port.
- `BOOKLOOP_SELLER_EMAIL` and `BOOKLOOP_SELLER_PASSWORD_HASH`: the existing
  Simpul Aksara email and its backend-only scrypt hash.
- The Seller password hash is backend-only scrypt data in `saltHex:hashHex`
  form. Generate it with `npm run auth:hash-password`; enter the password in
  the interactive terminal without echoing it.
- `BOOKLOOP_ADMIN_EMAIL`, `BOOKLOOP_ADMIN_PASSWORD_HASH`, and
  `BOOKLOOP_ADMIN_NAME`: optional credentials for the separate Admin portal.
  Configure an email and an scrypt hash before logging in at Management →
  Pengelola. Generate the hash with `npm run auth:hash-password` in the
  interactive terminal; do not put a plaintext password in `.env`, source
  control, or browser storage. There is no built-in/default Admin account.
- `BOOKLOOP_SELLER_WALLET_ADDRESS`: optional public base58 wallet address to
  pre-bind to the Simpul Aksara account. Leave it empty to bind the account
  when it first completes a valid Phantom signature. This is a public address
  only; never provide a seed phrase or private key.
- `BOOKLOOP_SOLANA_NETWORK`: network label displayed by the backend, such as
  `devnet`.
- `BOOKLOOP_AUTH_HOST` and `BOOKLOOP_AUTH_PORT`: backend bind address/port.
- `BOOKLOOP_AUTH_DB_PATH`: persistent SQLite database path. Back up this file
  securely; it contains account-to-shop assignments, wallet bindings, catalog
  records, and hashed session records.
- `BOOKLOOP_COOKIE_SAME_SITE`: normally `strict` when frontend and backend are
  same-site. Cross-site deployments require `none` and HTTPS.
- `BOOKLOOP_COOKIE_SECURE`: set `true` for HTTPS. If TLS terminates at a
  reverse proxy, also set `BOOKLOOP_TRUST_PROXY=true` and ensure it overwrites
  `X-Forwarded-Proto`.
- `VITE_BOOKLOOP_API_BASE_URL`: public backend origin. It may be blank during
  local Vite development when `/api` is served by the development proxy, but
  is required for the GitHub Pages build. Set the GitHub Actions repository
  variable `BOOKLOOP_API_BASE_URL` to the same HTTPS origin.
- `GROQ_API_KEY`: optional backend-only Groq key. Leave it blank until Mao is
  configured. Never add this value to a `VITE_` variable, frontend code, or
  the database.
- `GROQ_MODEL`, `GROQ_TEMPERATURE`, and `GROQ_MAX_TOKENS`: optional backend
  Mao model and response settings. Defaults are `openai/gpt-oss-20b`, `0.7`,
  and `650`.

The backend allows only `BOOKLOOP_APP_ORIGIN`, enables credentialed CORS for
that origin, and requires the `X-BookLoop-Request` header on state-changing
requests. Keep the frontend and backend on HTTPS in production; for
cross-origin cookies, configure the exact frontend origin, `SameSite=None`,
`Secure`, and a browser-compatible deployment where third-party-cookie
restrictions do not block the cookie.

Seller API routes under `/api/phantom/seller` include `login`, `nonce`,
`verify`, `session`, `logout`, `catalog`, `catalog/bootstrap`,
`orders`, `orders/:orderId/actions`, `wallet/change/login`,
`wallet/change/nonce`, `wallet/change/verify`, and `wallet/change/cancel`.
`POST /api/phantom/seller/catalog/submission` atomically saves a book and its
documentation; `GET /api/phantom/seller/books/:bookId/documents` returns the
authenticated Seller's persisted files. The regular catalog `PUT` cannot
submit a Pending book without a stored front-cover document.
Seller order actions enforce `pending → accepted/rejected → packing → shipping
→ delivered` on the backend, and each transition is recorded with its time.
`GET /api/health` is a backend availability check.

Admin sessions use a separate HttpOnly cookie and are created only from the
backend-configured `BOOKLOOP_ADMIN_EMAIL` and `BOOKLOOP_ADMIN_PASSWORD_HASH`.
Protected `/api/admin` routes provide platform summaries, Buyer/Seller/shop
records, catalog visibility controls, order details and status history, and
recent activity. `/api/admin/book-submissions` lists Pending submissions;
`GET /api/admin/book-submissions/:bookId` returns full review details, and
`GET /api/admin/book-submissions/:bookId/documents` returns review media for
Admin sessions only. Approval is rejected if the required front-cover photo
is missing. `POST /api/admin/book-submissions/:bookId/approve` or `/reject` records the
Admin identity and processing time. Rejections require a reason and are
visible only to the submitting Seller. These fields are stored on the existing
`shop_books` rows; startup migration adds the approval status, submitter,
submission/decision timestamps, processor, and rejection-reason columns. Admin
actions can suspend/reactivate Buyer accounts (which
revokes active sessions) and hide/show catalog entries without deleting
catalog or transaction history. Seller order transitions remain Seller-only.
`POST /api/admin/sellers` creates an additional Seller account for
`simpul-aksara`; the backend requires a valid email and a 12–128 character
initial password, stores only its scrypt hash, and leaves wallet binding to the
Seller's first signed login. `POST /api/admin/sellers/:email/status` suspends
or reactivates the account. Suspension revokes its active sessions and pending
wallet challenges. These actions are authorized in the backend and recorded in
`admin_audit_events`. Seller account management for other shops is deliberately
disabled until order statuses can be safely tracked per shop.
The Admin overview reads the same SQLite database as Buyer and Seller; it does
not maintain a separate order database.

Run `npm run auth:server` and `npm run dev` in separate terminals. The Vite
development server proxies `/api` to the configured auth host and port. The
backend uses Node's built-in `node:sqlite` and therefore requires Node 22.13 or
newer. The Simpul Aksara seller account remains configured by its existing
environment values. Display-only UMKM shops do not have Seller authentication.

Admin email/password authentication is verified by the backend against the
configured scrypt hash, and its session is an HttpOnly cookie. Buyer accounts
use separate backend authentication and sessions; they do not use Phantom and
cannot access Seller-only routes.

### Buyer accounts and demo checkout

Visitors can register or sign in with an email and password. Passwords are
stored as backend-only scrypt hashes. Buyer sessions use separate hashed
session IDs in HttpOnly cookies, expire after 8 hours, and are protected by
the same exact-origin and request-header checks as other state-changing API
routes. Buyer accounts, profile details, wishlist, cart, and orders are stored
in the shared SQLite database; protect and back up the database accordingly.

The Buyer Library uses the same public catalog. Wishlist and cart operations
are account-scoped, and checkout rechecks the current catalog price and stock
inside a database transaction before decrementing inventory. Checkout submits
only selected cart items and leaves unselected items in the cart. Checkout is
explicitly simulated: it does not charge a payment method or claim a real
shipment. Simulated orders from any public shop appear in the Simpul Aksara
Seller Dashboard; only that Seller can transition order status. Buyer tracking
reads the canonical order status, and each transition is recorded in SQLite.
Checkout records the recipient name, phone, street address,
city, district, postal code, and optional seller note for the Buyer and the
associated Seller transaction.

The Buyer dashboard has two primary navigation destinations: Beranda and
Buyer Library. Beranda's four-slide carousel is populated from the newest
available catalog records and rotates every six seconds; category
recommendations only use category metadata already present in the catalog.
Buyer Library supports search, filters, sorting, pagination, book details, and
direct purchase through the cart and simulated checkout. Order tracking follows
the backend order state; shipment only changes to Sampai after Seller
confirmation. The Seller's revenue and category charts use completed, paid
transactions from that Seller's catalog; months without qualifying sales show
zero and are labeled as having no data.

Book hash fields are removed from public catalog responses and Buyer
wishlist/cart data. Hashes remain available in an authenticated Buyer's own
successfully placed order items and are shown from the Buku yang Pernah Dibeli
shortcut.
The current catalog has no verified previous-user counts, so the Buyer detail
view explicitly reports when usage history is unavailable.

Buyer demo provisioning is optional and does not create any Seller accounts.
To provision one, set `BOOKLOOP_BUYER_DEMO_EMAIL`,
`BOOKLOOP_BUYER_DEMO_NAME`, `BOOKLOOP_BUYER_DEMO_PASSWORD_HASH`, and
`BOOKLOOP_BUYER_DEMO_BOOK_IDS` in `.env`. Use a separate real demo email and a
scrypt hash generated with `npm run auth:hash-password`. The final setting must
contain exactly 12 unique IDs of books in the shared catalog; these are stored
as clearly labeled demo history and do not decrement stock or create Seller
sales. Leave all four settings blank when no demo Buyer is needed. The backend
rejects partial, invalid, duplicate, or unknown demo configuration at startup.

Buyer endpoints under `/api/buyer` include `register`, `login`, `session`,
`logout`, `dashboard`, `profile`, `wishlist`, `cart`, and `checkout`. The
existing Seller authentication and catalog routes remain separate.

### Mao and Groq

The authenticated Buyer dashboard exposes Mao's chat panel. `GET
/api/mao/status` reports whether Groq is configured without returning the key.
Buyer-authenticated `GET` and `POST /api/mao/conversations`,
`GET/DELETE /api/mao/conversations/:conversationId`, and `POST /api/mao/chat`
provide persistent Buyer-scoped conversations and messages. Reads, writes,
and deletion are restricted to the session owner. Chat turns are stored only
after a successful answer (including safe refusals), and the backend builds
follow-up context from that conversation's stored messages rather than trusting
client-supplied history.

Mao retrieval uses public catalog books, public shop details, and platform
guidance. It never queries Buyer accounts, orders, addresses, or other private
Buyer data. Unmatched catalog questions and requests for personal/order
information are answered without calling Groq. Existing timeout, rate-limit,
and provider-error messages remain in place. When `GROQ_API_KEY` is blank,
the backend reports that Mao is not configured and does not fabricate AI
answers.

### External integrations not active

- **Payments:** Buyer checkout is still simulated. It does not charge a
  payment method, and no payment-provider webhook or verified `Paid` state is
  implemented.
- **Shipping:** Seller order progression is stored in BookLoop, but there is no
  carrier/aggregator API, rate quote, real tracking number, or provider
  webhook. Shipment status is not real-time carrier data.
- **Blockchain:** Phantom currently signs Seller authentication and wallet
  changes only. QR codes link to public book details; SHA-256 values are
  metadata fingerprints. No ownership transfer transaction is submitted or
  verified on-chain.

These features need a selected provider/network, sandbox credentials, and
end-to-end provider testing before they can be enabled. Do not put secret keys
in frontend variables or claim these integrations are live.

## Simulated book-history catalog

The seller book form assigns a history hash in its second step. It matches one
of 12 fixed sample histories, and each hash is reserved in browser local
storage after use, including after a book is deleted. Unknown or already-used
hashes cannot be saved. These histories are explicitly labeled **Data
Simulasi** in book details and public QR pages. They are demonstration records,
not transaction evidence, blockchain data, or proof of ownership.

The per-copy SHA-256 metadata fingerprint remains separate from this sample
history lookup hash and is not represented as on-chain verified.

## Validation

```powershell
npm run test:auth
npm run test:catalog
npm run test:history
npm run test:analytics
npm run lint
npm run build
```

The automated auth tests also cover Admin Seller account creation, status
changes, session revocation, audit history, and Buyer-isolated Mao conversations.
The analytics test verifies completed-sale category totals and zero-filled
months. Catalog tests check the exact 84-book and category totals. Moderation
tests verify the existing catalog migration, Seller submission, Admin
review/approval/rejection, resubmission, and Buyer visibility/cart/checkout
restrictions. These tests use generated keys, not a Phantom extension. A real
Phantom end-to-end login additionally requires the extension in the browser and
the intended account configuration above.
