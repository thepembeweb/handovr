# M1 Twilio configuration

Use the owner-provisioned Twilio number. Confirm the appointed account SID and active Auth Token are present in Vercel. In Voice settings, ensure the account has accepted Twilio's Conversation Relay terms. Record the number's previous configuration so the operator can restore it. Check the account and existing credit before authorizing the call budget.

After deploying and validating the intended Vercel origin, configure the incoming voice webhook on the existing number (or its linked TwiML App) as HTTPS POST to `/api/voice/inbound`. Configure the call status callback as HTTPS POST to `/api/voice/status`. The signed inbound response directs Twilio to admission and consent and configures the Relay WSS URL from the canonical origin after consent. No WebSocket template variables require entry in Twilio. Leave call recording disabled.

Try a signed real call only with approved test callers, a synthetic scenario, and the owner's budget. Never share raw DTMF, invite codes, connection strings or unredacted payloads in acceptance notes. If requests fail, check the method, exact path, stable origin, Vercel Deployment Protection, and active Twilio Auth Token. Roll back by restoring the saved number routing or disabling the test webhook before changing deployment configuration.

- [Twilio Conversation Relay onboarding](https://www.twilio.com/docs/voice/conversationrelay/onboarding)
- [Twilio request validation](https://www.twilio.com/docs/usage/security#validating-requests)
