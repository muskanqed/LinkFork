const prisma = require("../../config/db");

/**
 * Aggregates click counts grouped by country and country code
 * for all URLs owned by the specified user.
 */
const getGeographicClicksByUserId = async (userId) => {
  const userUrls = await prisma.url.findMany({
    where: { userId },
    select: { id: true },
  });

  if (userUrls.length === 0) {
    return [];
  }

  const urlObjectIds = userUrls.map((url) => ({ $oid: url.id }));

  const results = await prisma.click.aggregateRaw({
    pipeline: [
      {
        $match: {
          urlId: { $in: urlObjectIds },
          country: { $type: "string", $ne: "" },
        },
      },
      {
        $group: {
          _id: {
            country: "$country",
            countryCode: { $ifNull: ["$countryCode", null] },
          },
          clicks: { $sum: 1 },
        },
      },
      {
        $sort: {
          clicks: -1,
          "_id.country": 1,
        },
      },
      {
        $project: {
          _id: 0,
          country: "$_id.country",
          countryCode: "$_id.countryCode",
          clicks: 1,
        },
      },
    ],
  });

  return Array.isArray(results) ? results : [];
};

module.exports = {
  getGeographicClicksByUserId,
};
