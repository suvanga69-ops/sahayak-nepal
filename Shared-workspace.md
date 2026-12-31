# Sahayak Nepal shared workspace

This is a hackathon simulation. The phone service, SMS link, municipality, and partner organizations do not dispatch real-world help. Use sample contact details when sharing the hosted demo.

## Code layout

- `public.html` and `app.js` render the resident reporting and phone pages.
- `signin.html` and `signin.js` handle staff sign-in. The public reporting navigation does not link to this page. Staff can open `/signin` directly and choose a municipal or partner workspace.
- `network.js` handles shared browser requests and the municipal and partner dashboards.
- `tracking.js` handles the private tracking page, the location permission request, manual pin entry, and resident updates.
- `server.cjs` serves pages and API routes, validates reports, and stores cases.

The reporting page creates a private tracking link when a resident submits a case. After municipal verification, that link offers device location sharing. The browser asks the resident for permission and sends coordinates to the server. A manual pin is available if device location cannot be shared.

Run `start.cmd` on Windows with Node.js 24 or later installed. Keep the terminal open. The launcher opens the resident site. If port 8787 is busy, the server automatically uses the next available port and prints the correct URL. The standalone HTML file also contains the earlier offline demo.

| Panel | Local address | Access |
| --- | --- | --- |
| Resident intake | http://127.0.0.1:8787/web | Public |
| Simulated dial and SMS | http://127.0.0.1:8787/phone | Public |
| Municipal response desk | http://127.0.0.1:8787/admin | municipal.admin or shift.admin |
| Partner inbox | http://127.0.0.1:8787/partners | hill.ngo or valley.ingo |

The first launch generates separate passwords in `private/initial-logins.txt`. Give each person only their own credentials. Keep the private directory out of public hosting and source control.

## Try the complete handoff

1. Submit a resident report with a contact number, or dial 7000 in the phone simulator. Save the private tracking link shown after submission.
2. Open the admin panel and verify the report. The tracking page now offers location sharing. On the tracking page, use device location or the training location.
3. Return to admin and run **Search nearby NGOs and INGOs**. The search panel shows the center, radius, query steps, and registered partners within range.
4. Select one registered partner and send the verified case. Sign in to that partner's inbox in another tab to see the full report and send a progress update. Admin and partner sessions are independent. Use separate browser profiles for two partners.
5. Check the sender tracking page for the update. When the partner reports Assistance complete or Unable to help, review and close the case in admin.

## Register a partner

Only a registered organization within 25 km can receive a case. After an organization reports that it is unable to help, the municipality can close the case or pass it to another eligible organization. Reassignment removes access from the previous partner.

From this folder, run the following command with the organization's agreed name and office coordinates. It creates an account and adds its generated password to the private login file.

```
node server.cjs add-partner partner.username NGO "Organization name" 27.81 85.11
```

Use NGO or INGO as the type. Distance uses the organization's registered point. The two preloaded organizations are fictional training accounts.

## Access from residents' phones

The default server listens on this computer's loopback address. For a multi-device pilot, host this Node service behind HTTPS with a persistent, access-controlled volume for `SAHAYAK_DATA`. Set `COOKIE_SECURE=1` for HTTPS. Configure `HOST` and `PORT` for the hosting environment. Share the hosted /web and /phone addresses with residents. Device GPS requires permission. Google Maps links open the submitted coordinates. Phone calls and SMS delivery are simulated.

The search trail uses the two registered simulation partners without external credentials. Set `GOOGLE_PLACES_API_KEY` to search live Google Places results near the incident. Set `OPENAI_API_KEY` to generate disaster-specific search terms with AI. Without those keys, the panel labels the fallback search clearly and uses registered partners and general disaster-relief terms. Live discoveries remain unregistered until the municipality creates a partner account. Partner delivery is in-app.

## Hosted deployment

The local server also reads `.env.local` from this folder. It is excluded from Git and Docker. Keep server credentials there or in host environment variables.

### Regression checks

Run `npm test` on Node.js 24 or later to test the workflow against temporary SQLite databases and controlled API responses. With Microsoft Edge installed, run `npm ci` and `npm run test:browser` for mobile and desktop checks on a temporary local server. These checks use fictional reports. The separate `--live` option for the browser script targets the deployed demo, requires its private hosted login file, and creates two sample cases.

### Runtime settings

The Dockerfile runs Node.js 24 and listens on `HOST=0.0.0.0` and `PORT=10000`. The host may override `PORT`. Use `/healthz` as the health-check path. Serve the site over HTTPS so browser geolocation and secure login cookies work. The resident, phone simulator, tracking, admin, and partner routes are `/web`, `/phone`, `/track`, `/admin`, and `/partners`.

Mount a persistent, access-controlled volume at `SAHAYAK_DATA` for the SQLite database. If the host has only ephemeral storage, a restart can erase reports and accounts. Use that configuration only for a disposable demo. Set the four `SAHAYAK_*_PASSWORD` variables before first boot so hosted account passwords can be distributed. Keep the data directory and env files out of source control.

For Google integration, enable Places API (New) and Maps Embed API in a Google Cloud project. Set `GOOGLE_PLACES_API_KEY` on the server for nearby organization searches. Set a separate, HTTP-referrer-restricted `GOOGLE_MAPS_EMBED_KEY` for map previews on the public, admin, and partner pages. Google requires a billing account for Maps Embed API, although typical embed usage is free. Google Maps links remain available when the embed key is absent. Set `OPENAI_API_KEY` on the server for AI-generated search terms. All three keys are optional for the training simulation. Keep production Places credentials and all OpenAI keys on the server.

For a no-billing hackathon prototype, Google's Maps Demo Key supports Maps JavaScript API and Places API (New) with daily quotas. Set the same demo key as `GOOGLE_MAPS_JS_KEY` for the visible map and `GOOGLE_PLACES_API_KEY` for the server-side search. Maps Demo Key use is limited to testing and prototyping. Keep the full production setup above for a real service.
