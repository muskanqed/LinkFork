
const { nanoid } = require("nanoid");
const billingService = require("../billing/billing.service");

const urlRepository = require("./url.repository");
const {
  urlIdSchema,
  createUrlSchema,
  updateUrlSchema,
} = require("./url.validation");

const validateUrlId = (id) => {
  const result = urlIdSchema.safeParse(id);

  if (!result.success) {
    const error = new Error(
      result.error.issues[0]?.message || "Invalid URL ID format"
    );
    error.statusCode = 400;
    throw error;
  }

  return result.data;
};

const createUrl = async (data, userId) => {
  const validatedData = createUrlSchema.parse(data);

  await billingService.assertCanCreateUrl(userId);

  const shortCode = nanoid(7);

  return urlRepository.createUrl({
    userId,
    originalUrl: validatedData.originalUrl,
    shortCode,
  });
};

const getUrls = async (userId) => {
  return urlRepository.findByUserId(userId);
};

const getUrlById = async (id, userId) => {
  const validId = validateUrlId(id);
  const url = await urlRepository.findById(validId);

  if (!url || url.userId !== userId) {
    const error = new Error("URL not found");
    error.statusCode = 404;
    throw error;
  }

  const { userId: ownerId, ...publicUrl } = url;
  return publicUrl;
};

const updateUrl = async (id, data, userId) => {
  const validId = validateUrlId(id);
  const existingUrl = await urlRepository.findById(validId);

  if (!existingUrl || existingUrl.userId !== userId) {
    const error = new Error("URL not found");
    error.statusCode = 404;
    throw error;
  }

  const validatedData = updateUrlSchema.parse(data);

  return urlRepository.updateUrl(validId, {
    originalUrl: validatedData.originalUrl,
  });
};

const deleteUrl = async (id, userId) => {
  const validId = validateUrlId(id);
  const deletedUrl = await urlRepository.deleteUrl(validId, userId);

  if (!deletedUrl) {
    const error = new Error("URL not found");
    error.statusCode = 404;
    throw error;
  }

  return deletedUrl;
};

const getUrlsPagination = async (userId, page, limit) => {
  const skip = (page - 1) * limit;

  const [urls, totalItems] = await Promise.all([
    urlRepository.findByUserIdPaginated(
      userId,
      skip,
      limit
    ),
    urlRepository.countByUserId(userId)
  ]);

  return {
    urls,
    pagination: {
      page,
      limit,
      totalItems,
      totalPages: Math.ceil(totalItems / limit)
    }
  };
};

module.exports = {
  createUrl,
  getUrls,
  getUrlById,
  updateUrl,
  deleteUrl,
  getUrlsPagination
};
