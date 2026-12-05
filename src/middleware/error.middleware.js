module.exports = (err, req, res, next) => {
  console.error("⚠️ Backend error:", err.message, err.stack);
  const status = err.statusCode || 500;
  res.status(status).json({
    message: err.message || "Internal server error",
    stack: process.env.NODE_ENV === "development" ? err.stack : undefined,
  });
};