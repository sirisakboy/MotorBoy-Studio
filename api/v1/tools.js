"use strict";

const { prepareRequest, authenticate } = require("../../lib/api/security");

const TOOLS = [
  {
    name: "search_mechanic_knowledge",
    description: "ค้นหาความรู้ช่างจากเอกสารที่ผ่านการอนุมัติแล้ว",
    method: "POST",
    path: "/api/v1/knowledge/search",
    permission: "knowledge:read",
    side_effect: false
  },
  {
    name: "submit_knowledge_draft",
    description: "ส่งเอกสารความรู้เข้าคิวตรวจสอบ โดยยังไม่เผยแพร่ให้ AI ใช้ตอบ",
    method: "POST",
    path: "/api/v1/knowledge/documents",
    permission: "knowledge:write",
    side_effect: true,
    approval_required: true
  }
];

module.exports = function tools(req, res) {
  if (!prepareRequest(req, res)) return;
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET, OPTIONS");
    return res.status(405).json({ error: "method_not_allowed" });
  }
  if (!authenticate(req, res)) return;
  return res.status(200).json({ tools: TOOLS });
};
