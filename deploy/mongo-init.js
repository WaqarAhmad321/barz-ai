// Runs once, on MongoDB's first start with an empty data volume. The server's own user is limited
// to the barz database (readWrite for data, dbAdmin for the indexes migrations build); backups
// read as a backup-role user and restores write as a restore-role user, never as root.
function requiredEnv(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Set ${name} before MongoDB's first start.`);
  }
  return value;
}

db.getSiblingDB("barz").createUser({
  user: "barz",
  pwd: requiredEnv("MONGO_APP_PASSWORD"),
  roles: [
    { role: "readWrite", db: "barz" },
    { role: "dbAdmin", db: "barz" },
  ],
});

const admin = db.getSiblingDB("admin");
admin.createUser({
  user: "backup",
  pwd: requiredEnv("MONGO_BACKUP_PASSWORD"),
  roles: [{ role: "backup", db: "admin" }],
});
admin.createUser({
  user: "restore",
  pwd: requiredEnv("MONGO_RESTORE_PASSWORD"),
  roles: [{ role: "restore", db: "admin" }],
});
