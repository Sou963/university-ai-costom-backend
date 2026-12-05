const jwt = require("jsonwebtoken");
const { COOKIE_NAME } = require("../utils/token");

function authMiddleware(req, res, next) {
  try {
    // Primary: httpOnly cookie. Fallback: Bearer header (useful for API clients
    // and tools like Postman). Either way the token is verified the same way.
    const cookieToken = req.cookies?.[COOKIE_NAME];
    const authHeader = req.headers.authorization;
    const bearerToken =
      authHeader && authHeader.startsWith("Bearer ") ? authHeader.split(" ")[1] : null;

    const token = cookieToken || bearerToken;
    if (!token) {
      return res.status(401).json({ message: "Authentication required" });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET || "change-me");
    req.user = { id: decoded.userId, email: decoded.email, role: decoded.role };
    next();
  } catch (err) {
    return res.status(401).json({ message: "Invalid or expired session" });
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

module.exports = { authMiddleware, adminMiddleware };
