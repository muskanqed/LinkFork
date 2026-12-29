const prisma = require("../../config/db");

const createUrl = async (data) => {
  return prisma.url.create({
    data,
    select: {
      id: true,
      originalUrl: true,
      shortCode: true,
      createdAt: true,
      updatedAt: true
    }
  })
}

const findByUserId = async (userId) => {
  return prisma.url.findMany({
    where: { userId },
    select: {
      id: true,
      originalUrl: true,
      shortCode: true,
      createdAt: true,
      updatedAt: true,
    },
    orderBy: {
      createdAt: "desc",
    },
  });
};

const findById = async (id) => {
  return prisma.url.findUnique({
    where: {
      id
    }
  })
}

const updateUrl = async (id, data) => {
  return prisma.url.update({
    where: {
      id
    },
    data,
    select: {
      id: true,
      originalUrl: true,
      shortCode: true,
      createdAt: true,
      updatedAt: true
    }
  })
}

const deleteUrl = async (id, userId) => {
  return prisma.$transaction(async (tx) => {
    const existingUrl = await tx.url.findFirst({
      where: {
        id,
        userId,
      },
      select: {
        id: true,
        originalUrl: true,
        shortCode: true,
      },
    });

    if (!existingUrl) {
      return null;
    }

    // Delete dependent clicks first so Prisma's required Click -> Url relation
    // does not raise P2014 on MongoDB and no orphaned click records remain.
    await tx.click.deleteMany({
      where: {
        urlId: id,
      },
    });

    const result = await tx.url.deleteMany({
      where: {
        id,
        userId,
      },
    });

    if (result.count === 0) {
      return null;
    }

    return existingUrl;
  });
}

const findByUserIdPaginated = async (userId, skip, limit) => {
  return prisma.url.findMany({
    where: { userId },
    select: {
      id: true,
      originalUrl: true,
      shortCode: true,
      createdAt: true,
      updatedAt: true
    },
    orderBy: {
      createdAt: "desc"
    },
    skip,
    take: limit
  });
};

const countByUserId = async (userId) => {
  return prisma.url.count({
    where: { userId }
  });
};
module.exports = {
  createUrl,
  findByUserId,
  findById,
  updateUrl,
  deleteUrl,
  findByUserIdPaginated,
  countByUserId
}