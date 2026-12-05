const jwt = require("jsonwebtoken");
const { COOKIE_NAME } = require("../utils/token");

// A valid 24-hex ObjectId used for anonymous / guest requests. This lets the
// API work without a login (no more "Authentication required" errors) while
// keeping the same database types.
const GUEST_ID = "000000000000000000000001";
const GUEST_USER = {
  id: GUEST_ID,
  email: "guest@university.local",
  role: "student",
  isGuest: true,
};

function authMiddleware(req, res, next) {
  // Authentication is optional by default. Set REQUIRE_AUTH=true to enforce it.
  // A valid token still identifies the user; missing/invalid tokens fall back
  // to a guest identity instead of returning 401.
  const requireAuth = process.env.REQUIRE_AUTH === "true";
  try {
    const cookieToken = req.cookies?.[COOKIE_NAME];
    const authHeader = req.headers.authorization;
    const bearerToken =
      authHeader && authHeader.startsWith("Bearer ") ? authHeader.split(" ")[1] : null;

    const token = cookieToken || bearerToken;
    if (!token) {
      if (requireAuth) {
        return res.status(401).json({ message: "Authentication required" });
      }
      req.user = { ...GUEST_USER };
      return next();
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET || "change-me");
    req.user = {
      id: decoded.userId,
      email: decoded.email,
      role: decoded.role,
      isGuest: false,
    };
    return next();
  } catch (err) {
    if (requireAuth) {
      return res.status(401).json({ message: "Invalid or expired session" });
    }
    // Invalid or expired token: continue as guest rather than blocking.
    req.user = { ...GUEST_USER };
    return next();
  }
}

function adminMiddleware(req, res, next) {
  authMiddleware(req, res, () => {
    if (req.user.role !== "admin") {
      return res.status(403).json({ message: "Admin access required" });
    }
    next();
  });
}

module.exports = { authMiddleware, adminMiddleware, GUEST_USER, GUEST_ID };