from datetime import date
from decimal import Decimal
from operator import gt
from typing import Optional,Literal
from urllib import response

from fastapi import FastAPI
from pydantic import BaseModel, Field


class ExpenseCreate(BaseModel):
    amount: Decimal = Field(gt=0) #greater than 0, must be provided when creating an Expense instance
    description: Optional[str] = None #optional field, can be left blank when creating an Expense instance
    category:Literal["food", "transportation", "entertainment", "utilities", "other"] = Field(...) #required field, must be provided when creating an Expense instance
    date: date = Field(...) #required field, must be provided when creating an Expense instance 


class Expense(ExpenseCreate):
    id: int


app = FastAPI()
@app.post("/expenses", response_model=Expense, status_code=201)
def create_expense(payload: ExpenseCreate) -> Expense:
     new_id = len(expenses) + 1
     new_expense = Expense(
        id=new_id,
        **payload.model_dump()
    )
     expenses.append(new_expense)
     return new_expense
@app.get("/expenses", response_model=list[Expense])
def get_expenses() -> list[Expense]:
    return expenses
@app.get("/expenses/{id}", response_model=Expense)
@app.get("/expenses/{id}", response_model=Expense)
def get_expense(id: int) -> Expense:

    expense = next(
        (expense for expense in expenses if expense.id == id),
        None
    )

    if expense is None:
        raise HTTPException(
            status_code=404,
            detail="Expense not found"
        )

    return expense