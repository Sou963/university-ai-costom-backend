const { getUniversityData, isConfigured } = require("../services/university.service");

function handler(type) {
  return async (req, res, next) => {
    try {
      const data = await getUniversityData(type, req.user, req.query);
      res.json({ ...data, connectedToAdminPanel: isConfigured });
    } catch (error) {
      next(error);
    }
  };
}

module.exports = {
  notices: handler("notices"),
  courses: handler("courses"),
  schedule: handler("schedule"),
  results: handler("results"),
  registration: handler("registration"),
  status: (req, res) => {
    res.json({ connectedToAdminPanel: isConfigured, user: req.user });
  },
};
