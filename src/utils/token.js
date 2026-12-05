const jwt = require("jsonwebtoken");

// One cookie name so controllers and middleware always agree.
const COOKIE_NAME = "uni_token";

function signToken(user) {
  return jwt.sign(
    { userId: user._id.toString(), email: user.email, role: user.role },
    process.env.JWT_SECRET || "change-me",
    { expiresIn: process.env.JWT_EXPIRES_IN || "7d" }
  );
}

function publicUser(user) {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt,
  };
}

module.exports = { signToken, publicUser, COOKIE_NAME };
