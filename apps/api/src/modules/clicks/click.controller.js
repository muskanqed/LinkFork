const clickService = require('./click.service');

const getClicksByUrlId = async (req, res) => {
    try {

        const clicks = await clickService.getClicksByUrlId(req.userId);

        return res.status(200).send({
            success: true,
            data: clicks
        })
    }
    catch (error) {
        console.log(error);

        const response = {
            success: false,
            message: error.statusCode ? error.message : "Failed to fetch clicks"
        };

        if (error.code) {
            response.code = error.code;
        }

        if (error.meta) {
            Object.assign(response, error.meta);
        }

        return res.status(error.statusCode || 500).send(response);
    }
}

const getAllUserClicks = async (req, res) => {
    try {
        const clicks = await clickService.getAllUserClicks(req.userId);

        return res.status(200).send({
            success: true,
            data: clicks
        })
    }
    catch (error) {
        console.log(error);

        const response = {
            success: false,
            message: error.statusCode ? error.message : "Failed to fetch clicks"
        };

        if (error.code) {
            response.code = error.code;
        }

        if (error.meta) {
            Object.assign(response, error.meta);
        }

        return res.status(error.statusCode || 500).send(response);
    }
}

module.exports = {
    getClicksByUrlId,
    getAllUserClicks
}
