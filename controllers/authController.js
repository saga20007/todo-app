const crypto = require("crypto");
const User = require("../models/User");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const { sendVerificationEmail } = require("../services/emailService");

const CODE_TTL_MS = 10 * 60 * 1000; // durée de vie du code : 10 minutes
const RESEND_COOLDOWN_MS = 60 * 1000; // délai avant de redemander un code
const MAX_ATTEMPTS = 5; // essais autorisés par code

const normalizeEmail = (value) => String(value || "").trim().toLowerCase();

// Code à 6 chiffres tiré avec un générateur sûr
const generateCode = () =>
  String(crypto.randomInt(0, 1000000)).padStart(6, "0");

const signToken = (user) =>
  jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: "1d" });

// Crée un code, l'enregistre (haché) dans la base et le renvoie en clair
async function prepareCode(user) {
  const code = generateCode();
  user.verificationCodeHash = await bcrypt.hash(code, 8);
  user.verificationExpires = new Date(Date.now() + CODE_TTL_MS);
  user.verificationAttempts = 0;
  user.verificationSentAt = new Date();
  await user.save();

  if (process.env.EMAIL_DEBUG === "true") {
    console.log("Code de vérification (debug) :", code);
  }
  return code;
}

exports.register = async (req, res) => {
  const { name, password } = req.body || {};
  const email = normalizeEmail(req.body?.email);

  if (!name || !email || !password) {
    return res.status(400).json({ error: "Nom, email et mot de passe requis" });
  }
  if (password.length < 6) {
    return res
      .status(400)
      .json({ error: "Le mot de passe doit contenir au moins 6 caractères" });
  }

  try {
    let user = await User.findOne({ email }).select("+verificationExpires");

    // Compte déjà vérifié : l'email est pris
    if (user && user.verified) {
      return res.status(400).json({ error: "Email déjà utilisé ou invalide." });
    }

    // Compte en attente avec un code encore valable : on n'écrase rien
    if (user && user.verificationExpires && user.verificationExpires > new Date()) {
      return res.status(200).json({
        message: "Un code a déjà été envoyé. Vérifie ta boîte mail.",
        needsVerification: true,
        email,
      });
    }

    let isNewUser = false;

if (user) {
  // Ancien compte non vérifié dont le code a expiré
  user.name = name;
  user.password = password;
} else {
  user = new User({
    name,
    email,
    password,
    verified: false
  });

  isNewUser = true;
}

    const code = await prepareCode(user);

    try {
      await sendVerificationEmail(user.email, user.name, code, CODE_TTL_MS / 60000);
    } catch (mailErr) {
      console.error("Erreur envoi email :", mailErr.message);
      if (isNewUser) {
  await User.deleteOne({ _id: user._id, verified: false });
} else {
  user.verificationCodeHash = undefined;
  user.verificationExpires = undefined;
  user.verificationAttempts = 0;
  user.verificationSentAt = undefined;

  await user.save();
}
      return res.status(502).json({
        error: "Impossible d'envoyer l'email de vérification. Réessaie plus tard.",
      });
    }

    res.status(201).json({
      message: "Compte créé. Un code de vérification vient d'être envoyé par email.",
      needsVerification: true,
      email,
    });
  } catch (err) {
    console.error("Erreur register :", err);
    if (err.code === 11000) {
      return res.status(400).json({ error: "Email déjà utilisé ou invalide." });
    }
    res.status(500).json({ error: "Erreur serveur" });
  }
};

exports.verifyEmail = async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const code = String(req.body?.code || "").trim();

  if (!email || !/^\d{6}$/.test(code)) {
    return res.status(400).json({ error: "Email et code à 6 chiffres requis" });
  }

  try {
    const user = await User.findOne({ email }).select(
      "+verificationCodeHash +verificationExpires +verificationAttempts"
    );

    if (!user || user.verified || !user.verificationCodeHash) {
      return res.status(400).json({ error: "Code invalide ou expiré" });
    }
    if (user.verificationAttempts >= MAX_ATTEMPTS) {
      return res
        .status(429)
        .json({ error: "Trop d'essais. Demande un nouveau code." });
    }
    if (user.verificationExpires < new Date()) {
      return res
        .status(400)
        .json({ error: "Code expiré. Demande un nouveau code." });
    }

    const ok = await bcrypt.compare(code, user.verificationCodeHash);
    if (!ok) {
      user.verificationAttempts += 1;
      await user.save();
      const left = MAX_ATTEMPTS - user.verificationAttempts;
      return res.status(400).json({
        error:
          left > 0
            ? `Code incorrect. ${left} essai(s) restant(s).`
            : "Trop d'essais. Demande un nouveau code.",
      });
    }

    user.verified = true;
    user.verificationCodeHash = undefined;
    user.verificationExpires = undefined;
    user.verificationAttempts = undefined;
    user.verificationSentAt = undefined;
    await user.save();

    res.json({ message: "Compte vérifié", token: signToken(user) });
  } catch (err) {
    console.error("Erreur verifyEmail :", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
};

exports.resendCode = async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  if (!email) {
    return res.status(400).json({ error: "Email requis" });
  }

  const generic = {
    message:
      "Si un compte en attente existe pour cette adresse, un nouveau code a été envoyé.",
  };

  try {
    const user = await User.findOne({ email }).select("+verificationSentAt");

    // Même réponse si le compte n'existe pas ou est déjà vérifié
    if (!user || user.verified) {
      return res.json(generic);
    }

    const wait = user.verificationSentAt
      ? RESEND_COOLDOWN_MS - (Date.now() - user.verificationSentAt.getTime())
      : 0;
    if (wait > 0) {
      return res.status(429).json({
        error: `Patiente ${Math.ceil(wait / 1000)} secondes avant de redemander un code.`,
      });
    }

    const code = await prepareCode(user);

    try {
      await sendVerificationEmail(user.email, user.name, code, CODE_TTL_MS / 60000);
    } catch (mailErr) {
      console.error("Erreur envoi email :", mailErr.message);
      return res.status(502).json({
        error: "Impossible d'envoyer l'email de vérification. Réessaie plus tard.",
      });
    }

    res.json(generic);
  } catch (err) {
    console.error("Erreur resendCode :", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
};

exports.login = async (req, res) => {
  const { password } = req.body || {};
  const email = normalizeEmail(req.body?.email);

  if (!email || !password) {
    return res.status(400).json({ error: "Email et mot de passe requis" });
  }

  try {
    const user = await User.findOne({ email });
    if (!user) {
      return res.status(401).json({ error: "Utilisateur introuvable" });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ error: "Mot de passe incorrect" });
    }

    // Le mot de passe est bon, mais l'email n'a pas encore été vérifié
    if (user.verified === false) {
      return res.status(403).json({
        error: "Email non vérifié. Entre le code reçu par email.",
        code: "EMAIL_NOT_VERIFIED",
        email: user.email,
      });
    }

    res.json({ message: "Connexion réussie", token: signToken(user) });
  } catch (err) {
    console.error("Erreur login :", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
};

exports.me = async (req, res) => {
  try {
    const user = await User.findById(req.userId).select("-password");
    if (!user) {
      return res.status(404).json({ message: "Utilisateur introuvable" });
    }
    res.json(user);
  } catch (err) {
    res.status(500).json({ message: "Erreur serveur" });
  }
};