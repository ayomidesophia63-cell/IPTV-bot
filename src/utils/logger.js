const winston = require('winston');

const logger = winston.createLogger({
  level: 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.printf(({ timestamp, level, message, ...meta }) => {
      // Very basic sanitization
      let safeMessage = message;
      if (meta && meta.error) {
        safeMessage += ` | Error: ${meta.error}`;
      }
      return `[${timestamp}] ${level.toUpperCase()}: ${safeMessage}`;
    })
  ),
  transports: [
    new winston.transports.Console(),
    new winston.transports.File({ filename: 'logs/automation.log' })
  ],
});

module.exports = logger;
