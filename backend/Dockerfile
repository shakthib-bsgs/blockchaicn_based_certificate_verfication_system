FROM node:18-alpine

WORKDIR /app

# Copy package.json and package-lock.json first to leverage Docker cache
COPY package*.json ./

RUN npm install

# Copy the rest of the application
COPY . .

EXPOSE 5000

# We will override this in docker-compose for development
CMD ["npm", "start"]
