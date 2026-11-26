// Runs once, on MongoDB's first start with an empty data volume: the server's own user, limited
// to the barz database (readWrite for data, dbAdmin for the indexes migrations build).
db.getSiblingDB("barz").createUser({
  user: "barz",
  pwd: process.env.MONGO_APP_PASSWORD,
  roles: [
    { role: "readWrite", db: "barz" },
    { role: "dbAdmin", db: "barz" },
  ],
});
