const express = require("express");
const router = express.Router();
const { authenticate } = require("../middleware/authMiddleware");
const {
  getSuggestions,
  createSuggestion,
  updateSuggestionStatus,
  deleteSuggestion,
} = require("../controllers/suggestionController");

router.use(authenticate);

router.get("/", getSuggestions);
router.post("/", createSuggestion);
router.patch("/:id/status", updateSuggestionStatus);
router.delete("/:id", deleteSuggestion);

module.exports = router;
