const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
require("dotenv").config();

const todoRoutes = require("./routes/todoRoutes");
const authRoutes = require("./routes/authRoutes");

const app = express();

app.use(cors());
app.use(express.json());

app.use("/api/todos", todoRoutes);
app.use("/api/auth", authRoutes);

const PORT = process.env.PORT || 5000;

async function startServer() {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log("MongoDB connecte");

    app.listen(PORT, () => {
      console.log("Serveur demarre sur le port", PORT);
    });
  } catch (err) {
    console.error("Erreur de connexion MongoDB :", err);
    process.exit(1);
  }
}

startServer();