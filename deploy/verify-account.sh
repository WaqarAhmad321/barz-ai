#!/usr/bin/env bash
# Marks an account's email as verified, for the demo deploy that has no email sender
# (docs/runbooks/deploy.md, "Demo deploy"). Run it on the server once the account has signed up:
#   bash ~/barz/verify-account.sh artist@example.com
# It runs inside the server container, with the server's own driver and MONGODB_URI.
set -euo pipefail

# BARZ_OVERLAY picks the deploy overlay: docker-compose.atlas.yml (default) or docker-compose.dokploy.yml.
email="${1:?Usage: verify-account.sh <email>}"
cd "$(dirname "$0")"

# Same normalisation and update as the server's own verify step (server/src/modules/auth).
readonly VERIFY_SCRIPT='
const { MongoClient } = require("mongodb");
const email = process.env.VERIFY_EMAIL.trim().normalize("NFKC").toLowerCase();
const client = new MongoClient(process.env.MONGODB_URI);
(async () => {
  const now = new Date();
  const users = client.db().collection("users");
  const user = await users.findOne({ email_normalized: email, status: "active" });
  if (!user) {
    console.error(`No active account for ${email}. Sign up in the app first, then rerun.`);
    process.exitCode = 1;
    return;
  }
  if (user.email_verified_at) {
    console.log(`${email} was already verified.`);
    return;
  }
  await users.updateOne(
    { _id: user._id, email_verified_at: null },
    { $set: { email_verified_at: now, updated_at: now } },
  );
  console.log(`${email} is verified. Reload the app to continue.`);
})().finally(() => client.close());
'

docker compose -f docker-compose.prod.yml -f "${BARZ_OVERLAY:-docker-compose.atlas.yml}" exec -T \
  -e VERIFY_EMAIL="$email" server node -e "$VERIFY_SCRIPT"
