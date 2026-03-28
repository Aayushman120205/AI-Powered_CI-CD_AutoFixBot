const { ObjectId } = require("mongodb");
const operations = require("./operations");

/**
 * Bridge between dashboard/metrics and MongoDB operations.
 * This ensures the dashboard sees real data from MongoDB instead of mock data.
 */

module.exports = {
  // Attempt operations
  createAttempt: operations.createAttempt,
  updateAttempt: operations.updateAttempt,
  
  getAllAttempts: async (options) => {
    const attempts = await operations.getAllAttempts(options);
    // Map MongoDB _id to id for dashboard compatibility
    return attempts.map(a => ({
      ...a,
      id: a._id.toString(),
      commit_sha: a.commitSha,
      triggered_by: a.triggeredBy,
      pr_number: a.prNumber,
      pr_url: a.prUrl,
      created_at: a.createdAt,
    }));
  },

  // Log operations
  addLog: operations.addLog,
  getLogs: async (id) => {
    try {
      const logs = await operations.getLogs(id);
      return logs.map(l => ({
        ...l,
        created_at: l.createdAt
      }));
    } catch (e) {
      console.error("Error fetching logs:", e);
      return [];
    }
  },

  // Metrics
  getMetrics: async () => {
    return await operations.getMetrics();
  }
};
