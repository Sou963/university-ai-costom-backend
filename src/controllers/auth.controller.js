const bcrypt = require("bcryptjs");
const User = require("../models/User");
const { isDbReady } = require("../config/db");
const { signToken, publicUser, COOKIE_NAME } = require("../utils/token");

const DB_UNAVAILABLE = {
  message:
    "Accounts need a database connection. Set MONGO_URI on the server to enable registration and login.",
};

// Cookie settings shared by login/register/logout.
// localhost:3000 -> localhost:5000 is same-site, so "lax" works in dev.
function cookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: process.env.COOKIE_SAME_SITE || "lax",
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days, matches the default JWT expiry
    path: "/",
  };
}

async function register(req, res, next) {
  try {
    const { name, email, password } = req.body || {};

    if (!name || !email || !password) {
      return res.status(400).json({ message: "Name, email and password are required." });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ message: "Password must be at least 6 characters." });
    }
    if (!isDbReady()) return res.status(503).json(DB_UNAVAILABLE);

    const normalizedEmail = String(email).trim().toLowerCase();
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      return res.status(409).json({ message: "An account with this email already exists." });
    }

    const passwordHash = await bcrypt.hash(String(password), 10);
    const user = await User.create({
      name: String(name).trim(),
      email: normalizedEmail,
      passwordHash,
    });

    // Issue the JWT inside an httpOnly cookie so JavaScript cannot read it.
    res.cookie(COOKIE_NAME, signToken(user), cookieOptions());
    res.status(201).json({ user: publicUser(user) });
  } catch (error) {
    next(error);
  }
}

async function login(req, res, next) {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ message: "Email and password are required." });
    }
    if (!isDbReady()) return res.status(503).json(DB_UNAVAILABLE);

    const user = await User.findOne({ email: String(email).trim().toLowerCase() });
    if (!user) {
      return res.status(401).json({ message: "Invalid email or password." });
    }

    const valid = await bcrypt.compare(String(password), user.passwordHash);
    if (!valid) {
      return res.status(401).json({ message: "Invalid email or password." });
    }

    res.cookie(COOKIE_NAME, signToken(user), cookieOptions());
    res.json({ user: publicUser(user) });
  } catch (error) {
    next(error);
  }
}

async function me(req, res, next) {
  try {
    if (req.user?.isGuest || !isDbReady()) {
      return res.json({
        id: req.user?.id || "guest",
        name: req.user?.isGuest ? "Guest" : "User",
        email: req.user?.email || "guest@local",
        role: "student",
        isGuest: true,
      });
    }
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: "User not found." });
    res.json(publicUser(user));
  } catch (error) {
    next(error);
  }
}

async function updateProfile(req, res, next) {
  try {
    const { name } = req.body || {};
    if (!name || !String(name).trim()) {
      return res.status(400).json({ message: "Name cannot be empty." });
    }
    if (!isDbReady()) return res.status(503).json(DB_UNAVAILABLE);
    const user = await User.findByIdAndUpdate(
      req.user.id,
      { name: String(name).trim() },
      { new: true }
    );
    if (!user) return res.status(404).json({ message: "User not found." });
    res.json(publicUser(user));
  } catch (error) {
    next(error);
  }
}

async function changePassword(req, res, next) {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ message: "Current and new password are required." });
    }
    if (String(newPassword).length < 6) {
      return res.status(400).json({ message: "New password must be at least 6 characters." });
    }
    if (!isDbReady()) return res.status(503).json(DB_UNAVAILABLE);

    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: "User not found." });

    const valid = await bcrypt.compare(String(currentPassword), user.passwordHash);
    if (!valid) return res.status(400).json({ message: "Current password is incorrect." });

    user.passwordHash = await bcrypt.hash(String(newPassword), 10);
    await user.save();
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
}

async function logout(req, res) {
  // Clear the httpOnly cookie so the browser forgets the session.
  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: process.env.COOKIE_SAME_SITE || "lax",
    path: "/",
  });
  res.json({ ok: true });
}

module.exports = { register, login, me, updateProfile, changePassword, logout };
