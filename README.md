# Teion's Salon

The website and online booking for Teion's Salon in Enterprise, Trinidad and Tobago: a marketing site, client
sign-up and approval, appointment booking with a standby list, and an admin area for the owner.

## Stack

- `frontend/`: Vite and React single-page app (React Router, TanStack Query, React Aria Components, Clerk for sign-in).
- `backend/`: Express and Mongoose API on MongoDB (a replica set is required: bookings are written in transactions).
- Hosting: Render (see `render.yaml`). Email through Resend, rate limiting through Upstash.

## Running it locally

Node 24 or later.

```sh
cd backend
cp .env.example .env    # fill in your own values
npm install
npm run dev             # http://localhost:3000

cd ../frontend
cp .env.example .env    # needs a Clerk publishable key
npm install
npm run dev             # http://localhost:5173
```

The frontend's address must be listed in the backend's `FRONTEND_ORIGIN`.

## Tests

- Backend: `npm test` (unit and integration, on an in-memory MongoDB replica set) and `npm run test:concurrency`.
- Frontend: `npm test` (Vitest) and `npm run test:e2e` (Playwright on phone, tablet and desktop).

Secrets live only in local `.env` files and in the host's settings; never commit them.

All rights reserved.
