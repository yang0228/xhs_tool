/// <reference types="chrome" />
import { recordCreatorPublication } from "./creatorPublication";
import { creatorPublicationKey } from "../shared/creatorPublication";

// Open side panel on extension icon click
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(console.error);

// Listen for messages from side panel and content scripts
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "XHS_CREATOR_PUBLISHED") {
    void recordCreatorPublication(message, sender)
      .then(() => sendResponse(true), () => sendResponse(false));
    return true;
  }
  // Handle messages here as needed
  // For now, most communication is direct between sidepanel and content scripts

  if (message.type === "SCRAPE_PAGE") {
    // Forward to active tab's content script
    chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
      if (!tab?.id) {
        sendResponse({ success: false, error: "No active tab" });
        return;
      }
      chrome.tabs.sendMessage(tab.id, message, (response) => {
        sendResponse(response);
      });
    });
    return true; // Keep channel open for async response
  }

  return false;
});

chrome.tabs.onRemoved.addListener((tabId) => {
  // Let a successful receipt already in transit read its handoff before cleanup.
  setTimeout(() => void chrome.storage.session.remove(creatorPublicationKey(tabId)).catch(() => {}), 1000);
});

// On install, set default settings
chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get(["settings"], (result) => {
    if (!result.settings) {
      chrome.storage.local.set({
        settings: {
          backendUrl: "http://localhost:8000/api",
          aiModel: "claude-sonnet-4-20250514",
        },
      });
    }
  });
});

console.log("XHS Tool service worker started");
