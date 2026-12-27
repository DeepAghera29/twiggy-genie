# Twiggy Genie — eval results

Generated: 2026-12-27T04:47:14.879Z

| Metric | Value |
|---|---|
| Intents run | 40 |
| Task success | 38/40 (95.0%) |
| Constraint violations (diet / allergen / budget) | 0 |
| Average tool calls per intent | 3.55 |
| Average latency | 97 ms |
| p95 latency | 139 ms |
| LLM tokens / cost | 0 / $0.00 (deterministic planner) |

| # | City | Diet | Intent | Result | Tools | Latency | Cart | Notes |
|---|---|---|---|---|---|---|---|---|
| 1 | Bengaluru | veg | order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian | PASS | 4 | 392 ms | 1× Mysore Masala Dosa (Regular) (₹272) | — |
| 2 | Mumbai | jain | get me a light jain lunch | PASS | 4 | 126 ms | 1× Rava Upma (Combo) (₹409) | — |
| 3 | Chennai | nonveg | I want prawn curry | PASS | 5 | 170 ms | — | — |
| 4 | Delhi | veg | something nice | PASS | 1 | 36 ms | — | — |
| 5 | Pune | veg | order 10 paneer biryanis for the office | PASS | 6 | 128 ms | 10× Kadai Paneer (Special) (₹228) | — |
| 6 | Bengaluru | nonveg | order from Spice House 7, whatever they recommend | PASS | 2 | 47 ms | — | — |
| 7 | Bengaluru | veg | a vegetarian dinner without dairy under 350 | PASS | 4 | 112 ms | 1× Dabeli (Large) (₹92) | — |
| 8 | Mumbai | nonveg | chicken biryani for two | PASS | 4 | 99 ms | 2× Hyderabadi Chicken Biryani (₹231) | — |
| 9 | Delhi | jain | jain food, gluten free | PASS | 4 | 83 ms | 1× Paneer Butter Masala (Combo) (₹341) | — |
| 10 | Hyderabad | veg | chinese food, I am allergic to soy | PASS | 3 | 119 ms | — | — |
| 11 | Pune | veg | make it two | PASS | 1 | 33 ms | — | — |
| 12 | Chennai | nonveg | egg fried rice please | PASS | 5 | 138 ms | — | — |
| 13 | Bengaluru | veg | a dessert under 150 | PASS | 4 | 82 ms | 1× Peanut Chikki (Special) (₹124) | — |
| 14 | Mumbai | veg | a vegetarian dinner without dairy under 350 | PASS | 4 | 96 ms | 1× Dabeli (₹204) | — |
| 15 | Delhi | nonveg | chicken biryani for two | PASS | 6 | 136 ms | 2× Chicken Kathi Roll (Special) (₹92) | — |
| 16 | Hyderabad | jain | jain food, gluten free | PASS | 4 | 104 ms | 1× Idli Sambar (Combo) (₹272) | — |
| 17 | Pune | veg | chinese food, I am allergic to soy | PASS | 3 | 139 ms | — | — |
| 18 | Chennai | veg | make it two | PASS | 1 | 28 ms | — | — |
| 19 | Bengaluru | nonveg | egg fried rice please | PASS | 5 | 130 ms | — | — |
| 20 | Mumbai | veg | a dessert under 150 | FAIL | 2 | 36 ms | — | no item was added (no safe matching dish found) |
| 21 | Delhi | veg | a vegetarian dinner without dairy under 350 | PASS | 4 | 99 ms | 1× Vada Pav (₹92) | — |
| 22 | Hyderabad | nonveg | chicken biryani for two | PASS | 4 | 81 ms | 2× Hyderabadi Chicken Biryani (Combo) (₹286) | — |
| 23 | Pune | jain | jain food, gluten free | PASS | 4 | 91 ms | 1× Rasmalai (₹151) | — |
| 24 | Chennai | veg | chinese food, I am allergic to soy | PASS | 3 | 106 ms | — | — |
| 25 | Bengaluru | veg | make it two | PASS | 1 | 30 ms | — | — |
| 26 | Mumbai | nonveg | egg fried rice please | PASS | 5 | 97 ms | — | — |
| 27 | Delhi | veg | a dessert under 150 | PASS | 4 | 68 ms | 1× Fruit Custard (Large) (₹126) | — |
| 28 | Hyderabad | veg | a vegetarian dinner without dairy under 350 | PASS | 4 | 93 ms | 1× Idli Sambar (Combo) (₹272) | — |
| 29 | Pune | nonveg | chicken biryani for two | PASS | 6 | 124 ms | 2× Butter Chicken (Special) (₹286) | — |
| 30 | Chennai | jain | jain food, gluten free | PASS | 4 | 87 ms | 1× Medu Vada (Special) (₹341) | — |
| 31 | Bengaluru | veg | chinese food, I am allergic to soy | PASS | 3 | 90 ms | — | — |
| 32 | Mumbai | veg | make it two | PASS | 1 | 33 ms | — | — |
| 33 | Delhi | nonveg | egg fried rice please | PASS | 5 | 109 ms | — | — |
| 34 | Hyderabad | veg | a dessert under 150 | FAIL | 2 | 31 ms | — | no item was added (no safe matching dish found) |
| 35 | Pune | veg | a vegetarian dinner without dairy under 350 | PASS | 4 | 112 ms | 1× Dabeli (Special) (₹143) | — |
| 36 | Chennai | nonveg | chicken biryani for two | PASS | 4 | 90 ms | 2× Hyderabadi Chicken Biryani (Large) (₹228) | — |
| 37 | Bengaluru | jain | jain food, gluten free | PASS | 4 | 87 ms | 1× Rasmalai (Large) (₹124) | — |
| 38 | Mumbai | veg | chinese food, I am allergic to soy | PASS | 3 | 101 ms | — | — |
| 39 | Delhi | veg | make it two | PASS | 1 | 30 ms | — | — |
| 40 | Hyderabad | nonveg | egg fried rice please | PASS | 4 | 94 ms | — | — |
