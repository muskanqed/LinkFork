
const urlService = require("./url.service");
const { paginationSchema } = require("./url.validation");

const mapPrismaError = (error, fallbackMessage) => {
  if (error?.statusCode) {
    return {
      statusCode: error.statusCode,
      message: error.message,
      code: error.code,
      meta: error.meta,
    };
  }

  if (error?.name === "ZodError") {
    return {
      statusCode: 400,
      message: error.issues?.[0]?.message || "Invalid request payload",
    };
  }

  switch (error?.code) {
    case "P2023":
      return {
        statusCode: 400,
        message: "Invalid URL ID format",
      };
    case "P2025":
      return {
        statusCode: 404,
        message: "URL not found",
      };
    case "P2014":
      return {
        statusCode: 409,
        message: "Cannot delete URL because related records exist",
      };
    default:
      return {
        statusCode: 500,
        message: fallbackMessage,
      };
  }
};

const sendUrlError = (res, error, fallbackMessage) => {
  const mapped = mapPrismaError(error, fallbackMessage);
  const response = {
    success: false,
    message: mapped.message,
  };

  if (mapped.code) {
    response.code = mapped.code;
  }

  if (mapped.meta) {
    Object.assign(response, mapped.meta);
  }

  return res.status(mapped.statusCode).json(response);
};

const createUrl = async (req, res) => {
  try {
    const url = await urlService.createUrl(req.body, req.userId);

    return res.status(201).json({
      success: true,
      message: "URL created successfully",
      data: url,
    });
  } catch (error) {
    console.error(error);

    const response = {
      success: false,
      message: error.message,
    };

    if (error.code) {
      response.code = error.code;
    }

    if (error.meta) {
      Object.assign(response, error.meta);
    }

    return res.status(error.statusCode || 400).json(response);
  }
};

const getUrls = async (req, res) => {
  try {
    const urls = await urlService.getUrls(req.userId);

    return res.status(200).json({
      success: true,
      data: urls,
    });
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch URLs",
    });
  }
};

const getUrlById = async (req, res) => {
  try {
    const url = await urlService.getUrlById(
      req.params.id,
      req.userId
    );

    return res.status(200).json({
      success: true,
      data: url,
    });
  } catch (error) {
    console.error(error);

    return sendUrlError(res, error, "Failed to fetch URL");
  }
};

const updateUrl = async (req, res) => {
  try {
    const url = await urlService.updateUrl(
      req.params.id,
      req.body,
      req.userId
    );

    return res.status(200).json({
      success: true,
      message: "URL updated successfully",
      data: url,
    });
  } catch (error) {
    console.error(error);

    return sendUrlError(res, error, "Failed to update URL");
  }
};

const deleteUrl = async (req, res) => {
  try {
    const url = await urlService.deleteUrl(
      req.params.id,
      req.userId
    );

    return res.status(200).json({
      success: true,
      message: "URL deleted successfully",
      data: url,
    });
  } catch (error) {
    console.error(error);

    return sendUrlError(res, error, "Failed to delete URL");
  }
};

const getUrlsPagination = async (req, res, next) => {
  try {
    const result = paginationSchema.safeParse(req.query);

    if (!result.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid pagination parameters",
        errors: result.error.issues
      });
    }

    const { page, limit } = result.data;

    const data = await urlService.getUrlsPagination(
      req.userId,
      page,
      limit
    );

    return res.status(200).json({
      success: true,
      data
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  createUrl,
  getUrls,
  getUrlById,
  updateUrl,
  deleteUrl,
  getUrlsPagination
};
