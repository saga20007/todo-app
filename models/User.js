const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

const UserSchema = new mongoose.Schema({
  name: String,
  email: { type: String, required: true, unique: true },
  password: { type: String, required: true },

  // true par défaut : les comptes déjà existants restent valides.
  // Les nouveaux comptes sont créés avec verified: false.
  verified: { type: Boolean, default: true },

  // Champs de vérification, cachés par défaut (select: false)
  verificationCodeHash: { type: String, select: false },
  verificationExpires: { type: Date, select: false },
  verificationAttempts: { type: Number, default: 0, select: false },
  verificationSentAt: { type: Date, select: false },
});

UserSchema.pre("save", async function () {
  if (!this.isModified("password")) return;
  this.password = await bcrypt.hash(this.password, 10);
});

module.exports = mongoose.model("User", UserSchema);