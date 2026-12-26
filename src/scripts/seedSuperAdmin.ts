import mongoose from "mongoose";
import dotenv from "dotenv";
import bcrypt from "bcryptjs";
import User from "../models/User";

dotenv.config();

const run = async () => {
  const [email, password, name = "Super Admin"] = process.argv.slice(2);

  if (!email || !password) {
    console.log('Usage: npm run seed:superadmin -- <email> <password> "<name>"');
    process.exit(1);
  }


  if (password.length < 8) {
    console.log("Password must be at least 8 characters");
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGO_URI as string);
  const existing = await User.findOne({ email: email.toLowerCase() });
  if (existing) {
    console.log("A user with this email already exists:", email);
    process.exit(0);
  }
  
  const hashedPassword = await bcrypt.hash(password, 10);
  await User.create({ companyId: null, name, email, password: hashedPassword, role: "superadmin" });
  console.log("Super admin created:", email);
  process.exit(0);
};

run().catch((err) => {
  console.error("Failed:", err.message);
  process.exit(1);
});