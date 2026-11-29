const express = require("express");
const router = express.Router();
const {
  register,
  login,
  me,
  verifyEmail,
  resendCode,
} = require("../controllers/authController");
const auth = require("../middleware/auth");

router.post("/register", register);
router.post("/login", login);
router.post("/verify-email", verifyEmail);
router.post("/resend-code", resendCode);
router.get("/me", auth, me);

module.exports = router;
