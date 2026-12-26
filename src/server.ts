import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { connectDB } from "./config/db";
import authRoutes from "./routes/authRoutes";
import mobileRoutes from "./routes/mobile";
import adminRoutes from "./routes/admin";
import superadminRoutes from "./routes/superadmin";
import { errorHandler } from "./middleware/errorHandler";
import { startPatrolMonitor } from "./services/patrolMonitor";

dotenv.config();

const app = express();

app.use(cors());
app.use(express.json());

app.get("/api/health", (req, res) => {
    res.json({
        message: "Server is running"
    });
});
// 🔑 login for everyone (no token needed)
app.use("/api/auth", authRoutes);

// 📱 mobile app — employees (role: user)
app.use("/api/mobile", mobileRoutes);

// 💻 web dashboard — company admin (role: admin)
app.use("/api/admin", adminRoutes);

// 💻 web dashboard — platform owner (role: superadmin)
app.use("/api/superadmin", superadminRoutes);

// unknown URL → JSON 404 (instead of an HTML page)
app.use((req, res) => {
    res.status(404).json({ message: `Route not found: ${req.method} ${req.originalUrl}` });
});

// any error thrown in a route → JSON response (must be last)
app.use(errorHandler);

const PORT = process.env.PORT || 5000;

connectDB().then(() => {
    app.listen(PORT, () => {
        console.log(`Server is running on port ${PORT}`);
    });
    // every 5 min: raise alerts for patrol checkpoints nobody scanned (set PATROL_MONITOR=off to disable)
    if (process.env.PATROL_MONITOR !== "off") startPatrolMonitor(5);
});

