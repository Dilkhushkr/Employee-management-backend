import mongoose from "mongoose";
import dotenv from "dotenv";
import bcrypt from "bcryptjs";
import User from "../models/User";

dotenv.config();

// Sets a new password for an existing superadmin (passwords are hashed, so the old one can't be recovered).
// Usage: npm run reset:superadmin -- <email> <newPassword>
const run = async () => {
  const [email, password] = process.argv.slice(2);

  if (!email || !password) {
    console.log("Usage: npm run reset:superadmin -- <email> <newPassword>");
    process.exit(1);
  }
  if (password.length < 8) {
    console.log("Password must be at least 8 characters");
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGO_URI as string);

  // only superadmins — this script must never change an admin's or employee's password
  const user = await User.findOne({ email: email.toLowerCase(), role: "superadmin" });
  if (!user) {
    console.log("No superadmin found with email:", email);
    process.exit(1);
  }

  user.password = await bcrypt.hash(password, 10);
  await user.save();
  console.log("Password reset for superadmin:", email);
  process.exit(0);
};

run().catch((err) => {
  console.error("Failed:", err.message);
  process.exit(1);
});
